/**
 * Unit tests for the post-sign-in redirect check (open-redirect protection).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { safeRedirectPath } from "../lib/safe-redirect.ts";

describe("safeRedirectPath", () => {
  it("keeps same-origin paths, with query and hash", () => {
    assert.equal(safeRedirectPath("/dashboard"), "/dashboard");
    assert.equal(safeRedirectPath("/admin/tickets/HND-1?tab=a#r"), "/admin/tickets/HND-1?tab=a#r");
  });

  it("rejects anything that leaves the origin", () => {
    for (const bad of [
      "//evil.example",
      "/\\evil.example",
      "/\\\\evil.example",
      "/\t/evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "dashboard",
      "",
    ]) {
      assert.equal(safeRedirectPath(bad), null, JSON.stringify(bad));
    }
  });

  it("rejects missing and non-string values", () => {
    assert.equal(safeRedirectPath(undefined), null);
    assert.equal(safeRedirectPath(null), null);
    assert.equal(safeRedirectPath(["/a", "/b"]), null);
  });
});
