import { describe, expect, it } from "vitest";
import { lookupOrder, searchFaq } from "../src/tools.js";

describe("tools", () => {
  it("looks up a known fictional order", () => {
    const order = lookupOrder("NL-1042");
    expect(order).not.toBeNull();
    expect(order?.status).toBe("shipped");
    expect(order?.orderId).toBe("NL-1042");
  });

  it("returns null for an unknown order", () => {
    expect(lookupOrder("NL-9999")).toBeNull();
  });

  it("finds the return window in the FAQ", () => {
    const hits = searchFaq("return window");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.text.toLowerCase()).toContain("30 days");
  });

  it("finds the shipping time in the FAQ", () => {
    const hits = searchFaq("shipping time");
    expect(hits.some((hit) => hit.text.includes("3 to 5 business days"))).toBe(true);
  });
});
