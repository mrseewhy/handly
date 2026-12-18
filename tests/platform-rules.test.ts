/**
 * Unit tests for the super-admin console's rules (lib/platform-rules.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deleteRefusal, validateSuspendReason } from "../lib/platform-rules.ts";

describe("validateSuspendReason", () => {
  it("normalises a reason", () => {
    assert.deepEqual(validateSuspendReason("  Unpaid   invoice "), { ok: true, reason: "Unpaid invoice" });
  });

  it("refuses empty, tiny and huge reasons", () => {
    for (const bad of ["", "  ", "no", "x".repeat(201)]) {
      assert.equal(validateSuspendReason(bad).ok, false, JSON.stringify(bad));
    }
  });
});

describe("deleteRefusal", () => {
  const suspended = { slug: "acme", status: "suspended" as const };

  it("requires the organisation to be suspended first", () => {
    assert.match(deleteRefusal({ slug: "acme", status: "active" }, "acme")!, /suspend/i);
  });

  it("requires the subdomain to be typed exactly (case and spaces aside)", () => {
    assert.match(deleteRefusal(suspended, "acm")!, /Type "acme"/);
    assert.match(deleteRefusal(suspended, "")!, /Type "acme"/);
    assert.equal(deleteRefusal(suspended, " ACME "), null);
    assert.equal(deleteRefusal(suspended, "acme"), null);
  });
});
