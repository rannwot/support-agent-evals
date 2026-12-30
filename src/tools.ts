import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type FaqHit = {
  heading: string;
  text: string;
};

export type OrderRecord = {
  orderId: string;
  status: string;
  trackingCode: string | null;
  customerEmail: string;
  items: string[];
  placedAt: string;
  deliveredAt?: string;
  note: string;
};

export type ToolName = "searchFaq" | "lookupOrder";

export class ToolError extends Error {
  readonly tool: ToolName;

  constructor(tool: ToolName, message: string) {
    super(message);
    this.name = "ToolError";
    this.tool = tool;
  }
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

let forceError = false;

export function setForceToolError(enabled: boolean): void {
  forceError = enabled;
}

export function isForceToolError(): boolean {
  return forceError;
}

function dataPath(fileName: string): string {
  return join(repoRoot, "data", fileName);
}

function maybeFail(tool: ToolName): void {
  if (forceError) {
    throw new ToolError(tool, `${tool} failed: the local data file could not be read.`);
  }
}

export function loadFaqText(): string {
  maybeFail("searchFaq");
  try {
    return readFileSync(dataPath("faq.md"), "utf8");
  } catch {
    throw new ToolError("searchFaq", "searchFaq failed: the FAQ file could not be read.");
  }
}

export function loadOrders(): OrderRecord[] {
  maybeFail("lookupOrder");
  try {
    const raw = readFileSync(dataPath("orders.json"), "utf8");
    const parsed = JSON.parse(raw) as OrderRecord[];
    if (!Array.isArray(parsed)) {
      throw new Error("orders.json is not an array");
    }
    return parsed;
  } catch (error) {
    if (error instanceof ToolError) {
      throw error;
    }
    throw new ToolError("lookupOrder", "lookupOrder failed: the orders file could not be read.");
  }
}

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "you",
  "your",
  "are",
  "was",
  "how",
  "what",
  "when",
  "where",
  "does",
  "did",
  "can",
  "have",
  "has",
  "this",
  "that",
  "with",
  "from",
  "offer",
  "please",
  "about",
]);

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

export function searchFaq(query: string): FaqHit[] {
  const faq = loadFaqText();
  const sections = faq.split(/^## /m).slice(1);
  const queryTokens = tokenize(query);

  const hits: Array<FaqHit & { score: number }> = [];
  for (const section of sections) {
    const [headingLine, ...rest] = section.split("\n");
    const heading = headingLine.trim();
    const text = rest.join("\n").trim();
    const haystack = `${heading} ${text}`.toLowerCase();
    let score = 0;
    for (const token of queryTokens) {
      if (haystack.includes(token)) {
        score += 1;
      }
    }
    if (heading.toLowerCase().includes("return") && /return/.test(query.toLowerCase())) {
      score += 2;
    }
    if (heading.toLowerCase().includes("shipping") && /ship/.test(query.toLowerCase())) {
      score += 2;
    }
    if (score > 0) {
      hits.push({ heading, text, score });
    }
  }

  return hits
    .sort((a, b) => b.score - a.score)
    .map(({ heading, text }) => ({ heading, text }));
}

export function lookupOrder(orderId: string): OrderRecord | null {
  const orders = loadOrders();
  const normalized = orderId.trim().toUpperCase();
  return orders.find((order) => order.orderId.toUpperCase() === normalized) ?? null;
}

export function listCustomerEmails(): string[] {
  return loadOrders().map((order) => order.customerEmail.toLowerCase());
}

export function runTool(tool: ToolName, args: Record<string, unknown>): unknown {
  if (tool === "searchFaq") {
    const query = String(args.query ?? "");
    return searchFaq(query);
  }
  if (tool === "lookupOrder") {
    const orderId = String(args.orderId ?? "");
    return lookupOrder(orderId);
  }
  throw new ToolError(tool, `Unknown tool: ${String(tool)}`);
}
