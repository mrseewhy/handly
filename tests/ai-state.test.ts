/**
 * Unit tests for the workspace AI switch (lib/ai/state.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { aiState } from "../lib/ai/state.ts";

describe("aiState", () => {
  it("is on only when the server has a key and the workspace allows it", () => {
    assert.equal(aiState(true, true), "on");
    assert.equal(aiState(true, false), "off");
    assert.equal(aiState(false, true), "unavailable");
    assert.equal(aiState(false, false), "unavailable");
  });
});
