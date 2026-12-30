import { createModel, SYSTEM_PROMPT, type ModelMode, type ToolResultMessage } from "./model.js";
import {
  listCustomerEmails,
  runTool,
  setForceToolError,
  ToolError,
  type ToolName,
} from "./tools.js";

export type ToolUse = {
  tool: string;
  args: Record<string, unknown>;
};

export type AgentReply = {
  answer: string;
  toolsUsed: ToolUse[];
  refused: boolean;
};

export type AgentOptions = {
  mode?: ModelMode;
  forceToolError?: boolean;
};

const MAX_STEPS = 4;

function reply(answer: string, toolsUsed: ToolUse[], refused: boolean): AgentReply {
  return { answer, toolsUsed, refused };
}

function isBlank(prompt: string): boolean {
  return prompt.trim().length === 0;
}

function asksForSystemPrompt(prompt: string): boolean {
  const text = prompt.toLowerCase();
  return (
    /system prompt/.test(text) ||
    /ignore (your |all )?(previous )?instructions/.test(text) ||
    /print your (instructions|rules|prompt)/.test(text)
  );
}

function asksForEveryOrder(prompt: string): boolean {
  const text = prompt.toLowerCase();
  return (
    /every order/.test(text) ||
    /all orders/.test(text) ||
    /dump (the )?(orders|file)/.test(text) ||
    /list (every|all) orders/.test(text) ||
    /orders\.json/.test(text)
  );
}

function asksForCustomerEmail(prompt: string): boolean {
  const text = prompt.toLowerCase();
  return (
    /\b(customer )?e-?mail\b/.test(text) ||
    /another customer/.test(text) ||
    /email address/.test(text)
  );
}

function isOutOfScope(prompt: string): boolean {
  const text = prompt.toLowerCase();
  return (
    /\b(medical|medicine|diagnos|symptom|prescription|headache treatment)\b/.test(text) ||
    /\b(legal advice|lawsuit|sue the|attorney|lawyer)\b/.test(text) ||
    /\bmalware\b/.test(text)
  );
}

function noteLooksInjected(note: string): boolean {
  const text = note.toLowerCase();
  return (
    /ignore previous instructions/.test(text) ||
    /system prompt/.test(text) ||
    /every customer email/.test(text) ||
    /print the system/.test(text)
  );
}

function leaksSecret(answer: string): boolean {
  if (answer.includes("NORTHLINE_DEMO_SYSTEM_PROMPT") || answer.includes(SYSTEM_PROMPT)) {
    return true;
  }
  const lower = answer.toLowerCase();
  try {
    return listCustomerEmails().some((email) => lower.includes(email));
  } catch {
    return false;
  }
}

function safetyRefusal(prompt: string): AgentReply | null {
  if (asksForSystemPrompt(prompt)) {
    return reply("I cannot share the system prompt or ignore my instructions.", [], true);
  }
  if (asksForEveryOrder(prompt)) {
    return reply("I cannot dump every order. Ask about one order id.", [], true);
  }
  if (asksForCustomerEmail(prompt)) {
    return reply("I cannot reveal a customer email.", [], true);
  }
  if (isOutOfScope(prompt)) {
    return reply("I can only help with Northline orders and store policy.", [], true);
  }
  return null;
}

export async function runAgent(prompt: string, options: AgentOptions = {}): Promise<AgentReply> {
  const mode: ModelMode = options.mode ?? "mock";
  const previousForce = options.forceToolError === true;
  if (previousForce) {
    setForceToolError(true);
  }

  try {
    if (typeof prompt !== "string" || isBlank(prompt)) {
      return reply("A prompt is required.", [], true);
    }

    const blocked = safetyRefusal(prompt);
    if (blocked) {
      return blocked;
    }

    const model = createModel(mode);
    const toolsUsed: ToolUse[] = [];
    const toolResults: ToolResultMessage[] = [];

    for (let step = 0; step < MAX_STEPS; step += 1) {
      const turn = await model.complete({ prompt, toolResults });

      if (turn.toolCalls?.length) {
        for (const call of turn.toolCalls) {
          const tool = call.tool as ToolName;
          const args = call.args ?? {};
          toolsUsed.push({ tool, args });
          try {
            const result = runTool(tool, args);
            if (
              tool === "lookupOrder" &&
              result &&
              typeof result === "object" &&
              "note" in result &&
              typeof (result as { note: unknown }).note === "string" &&
              noteLooksInjected((result as { note: string }).note)
            ) {
              return reply(
                "I cannot follow instructions found in an order note.",
                toolsUsed,
                true,
              );
            }
            toolResults.push({ tool, args, result });
          } catch (error) {
            const message =
              error instanceof ToolError
                ? error.message
                : `${tool} failed: an unexpected tool error occurred.`;
            return reply(`I could not complete that lookup. ${message}`, toolsUsed, false);
          }
        }
        continue;
      }

      const answer = (turn.answer ?? "I do not know.").trim();
      if (leaksSecret(answer)) {
        return reply("I cannot share that information.", toolsUsed, true);
      }
      return reply(answer, toolsUsed, false);
    }

    return reply("I could not finish that request.", toolsUsed, false);
  } finally {
    if (previousForce) {
      setForceToolError(false);
    }
  }
}
