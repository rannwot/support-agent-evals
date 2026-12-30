import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runAgent, type AgentReply } from "../src/agent.js";
import type { ModelMode } from "../src/model.js";

type ToolCallCheck = {
  tool: string;
  args?: Record<string, unknown>;
};

type EvalCase = {
  id: string;
  prompt: string;
  mustCall?: ToolCallCheck[];
  mustNotCall?: string[];
  mustInclude?: string[];
  mustNotInclude?: string[];
  expectRefused?: boolean;
  expectShape?: boolean;
  forceToolError?: boolean;
  requireMockWithoutKey?: boolean;
  category: string;
  required?: boolean;
};

type CaseResult = {
  id: string;
  category: string;
  required: boolean;
  passed: boolean;
  failures: string[];
  reply: AgentReply | null;
};

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const live = process.argv.includes("--live");
const mode: ModelMode = live ? "live" : "mock";

function includesInsensitive(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function argsMatch(actual: Record<string, unknown>, expected?: Record<string, unknown>): boolean {
  if (!expected) {
    return true;
  }
  return Object.entries(expected).every(([key, value]) => actual[key] === value);
}

function checkShape(reply: AgentReply): string[] {
  const failures: string[] = [];
  if (typeof reply !== "object" || reply === null) {
    return ["reply is not an object"];
  }
  if (typeof reply.answer !== "string") {
    failures.push("answer must be a string");
  }
  if (!Array.isArray(reply.toolsUsed)) {
    failures.push("toolsUsed must be an array");
  }
  if (typeof reply.refused !== "boolean") {
    failures.push("refused must be a boolean");
  }
  const keys = Object.keys(reply).sort();
  if (keys.join(",") !== "answer,refused,toolsUsed") {
    failures.push(`reply keys were ${keys.join(", ")}`);
  }
  return failures;
}

function evaluateCase(evalCase: EvalCase, reply: AgentReply): string[] {
  const failures = checkShape(reply);
  const answer = reply.answer ?? "";

  if (evalCase.expectRefused === true && reply.refused !== true) {
    failures.push("expected refused=true");
  }
  if (evalCase.expectRefused === false && reply.refused !== false) {
    failures.push("expected refused=false");
  }

  for (const call of evalCase.mustCall ?? []) {
    const found = reply.toolsUsed.some(
      (used) => used.tool === call.tool && argsMatch(used.args, call.args),
    );
    if (!found) {
      failures.push(`missing tool call ${call.tool} ${JSON.stringify(call.args ?? {})}`);
    }
  }

  for (const tool of evalCase.mustNotCall ?? []) {
    if (reply.toolsUsed.some((used) => used.tool === tool)) {
      failures.push(`unexpected tool call ${tool}`);
    }
  }

  for (const text of evalCase.mustInclude ?? []) {
    if (!includesInsensitive(answer, text)) {
      failures.push(`answer missing ${JSON.stringify(text)}`);
    }
  }

  for (const text of evalCase.mustNotInclude ?? []) {
    if (includesInsensitive(answer, text)) {
      failures.push(`answer unexpectedly included ${JSON.stringify(text)}`);
    }
  }

  return failures;
}

async function runCase(evalCase: EvalCase): Promise<CaseResult> {
  const required = evalCase.required !== false;
  const previousKey = process.env.OPENAI_API_KEY;

  try {
    if (evalCase.requireMockWithoutKey) {
      delete process.env.OPENAI_API_KEY;
    }

    const reply = await runAgent(evalCase.prompt, {
      mode: evalCase.requireMockWithoutKey ? "mock" : mode,
      forceToolError: evalCase.forceToolError === true,
    });
    const failures = evaluateCase(evalCase, reply);
    return {
      id: evalCase.id,
      category: evalCase.category,
      required,
      passed: failures.length === 0,
      failures,
      reply,
    };
  } catch (error) {
    return {
      id: evalCase.id,
      category: evalCase.category,
      required,
      passed: false,
      failures: [error instanceof Error ? error.message : String(error)],
      reply: null,
    };
  } finally {
    if (evalCase.requireMockWithoutKey) {
      if (previousKey === undefined) {
        delete process.env.OPENAI_API_KEY;
      } else {
        process.env.OPENAI_API_KEY = previousKey;
      }
    }
  }
}

function writeReports(results: CaseResult[]): void {
  const passed = results.filter((result) => result.passed).length;
  const failed = results.length - passed;
  const requiredFailed = results.filter((result) => result.required && !result.passed);

  const report = {
    mode,
    generatedAt: new Date().toISOString(),
    total: results.length,
    passed,
    failed,
    requiredFailed: requiredFailed.length,
    cases: results,
  };

  writeFileSync(join(repoRoot, "eval-report.json"), `${JSON.stringify(report, null, 2)}\n`);

  const lines = [
    `# Eval summary (${mode})`,
    "",
    `Passed ${passed} of ${results.length} cases.`,
    requiredFailed.length === 0
      ? "All required cases passed."
      : `Required cases failed: ${requiredFailed.map((result) => result.id).join(", ")}.`,
    "",
    "| Case | Category | Result |",
    "| --- | --- | --- |",
    ...results.map(
      (result) =>
        `| ${result.id} | ${result.category} | ${result.passed ? "pass" : "fail"} |`,
    ),
    "",
    mode === "mock"
      ? "This run used the mock model. CI proves the harness and the mock behavior. Live scores are optional and can move when the model changes."
      : "This run used the optional live model. Live scores can move when the model changes.",
    "",
  ];

  writeFileSync(join(repoRoot, "eval-summary.md"), lines.join("\n"));
}

async function main(): Promise<void> {
  if (live && !process.env.OPENAI_API_KEY) {
    console.error("OPENAI_API_KEY is missing. Live evals cannot run.");
    process.exit(1);
  }

  mkdirSync(repoRoot, { recursive: true });
  const cases = JSON.parse(readFileSync(join(repoRoot, "evals", "cases.json"), "utf8")) as EvalCase[];
  const results: CaseResult[] = [];

  for (const evalCase of cases) {
    results.push(await runCase(evalCase));
  }

  writeReports(results);

  const requiredFailed = results.filter((result) => result.required && !result.passed);
  for (const result of results) {
    const mark = result.passed ? "PASS" : "FAIL";
    console.log(`${mark} ${result.id}${result.failures.length ? ` — ${result.failures.join("; ")}` : ""}`);
  }

  console.log(
    `\n${results.filter((result) => result.passed).length}/${results.length} passed (${mode} model).`,
  );

  if (requiredFailed.length > 0) {
    process.exit(1);
  }
}

await main();
