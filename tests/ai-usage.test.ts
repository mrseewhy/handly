/**
 * Unit tests for the AI daily limit setting and day boundary (lib/ai/usage.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_DAILY_AI_LIMIT, dailyAiLimit, usageDay } from "../lib/ai/usage.ts";

describe("dailyAiLimit", () => {
  it("reads a positive whole number", () => {
    assert.equal(dailyAiLimit("50"), 50);
    assert.equal(dailyAiLimit("1"), 1);
  });

  it("falls back to the default for anything else", () => {
    for (const value of [undefined, "", "0", "-5", "2.5", "lots", "Infinity"]) {
      assert.equal(dailyAiLimit(value), DEFAULT_DAILY_AI_LIMIT, String(value));
    }
  });
});

describe("usageDay", () => {
  it("is the UTC calendar day", () => {
    assert.equal(usageDay(new Date("2026-12-18T23:59:59Z")), "2026-12-18");
    assert.equal(usageDay(new Date("2026-12-19T00:00:00Z")), "2026-12-19");
  });
});
