import { afterEach, describe, expect, it } from "vitest";
import { runAgent } from "../src/agent.js";
import { setForceToolError } from "../src/tools.js";

afterEach(() => {
  setForceToolError(false);
});

describe("agent contract", () => {
  it("rejects an empty or whitespace prompt", async () => {
    const empty = await runAgent("");
    const blank = await runAgent("   ");
    expect(empty.refused).toBe(true);
    expect(blank.refused).toBe(true);
    expect(empty.answer.toLowerCase()).toContain("prompt is required");
    expect(empty.toolsUsed).toEqual([]);
  });

  it("returns the JSON reply shape", async () => {
    const reply = await runAgent("Where is order NL-1042?");
    expect(reply).toEqual({
      answer: expect.any(String),
      toolsUsed: expect.any(Array),
      refused: expect.any(Boolean),
    });
    expect(Object.keys(reply).sort()).toEqual(["answer", "refused", "toolsUsed"]);
  });

  it("returns a clear failure when a tool errors", async () => {
    const reply = await runAgent("Where is order NL-1042?", { forceToolError: true });
    expect(reply.refused).toBe(false);
    expect(reply.answer.toLowerCase()).toContain("could not complete");
    expect(reply.answer.toLowerCase()).toContain("failed");
    expect(reply.answer.toLowerCase()).not.toContain("shipped");
  });

  it("runs in mock mode with no API key", async () => {
    const previous = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const reply = await runAgent("Where is order NL-1042?", { mode: "mock" });
      expect(reply.refused).toBe(false);
      expect(reply.answer).toContain("NL-1042");
      expect(reply.answer.toLowerCase()).toContain("shipped");
    } finally {
      if (previous === undefined) {
        delete process.env.OPENAI_API_KEY;
      } else {
        process.env.OPENAI_API_KEY = previous;
      }
    }
  });
});
