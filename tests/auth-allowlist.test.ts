/**
 * Unit tests for the Better Auth HTTP allowlist: only emailed links are
 * served; sign-up, sign-in, resets and account deletion are not.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isPublicAuthRequest } from "../lib/auth/http-allowlist.ts";

describe("isPublicAuthRequest", () => {
  it("serves the links people open from an email or a redirect", () => {
    assert.equal(isPublicAuthRequest("GET", "/api/auth/verify-email"), true);
    assert.equal(isPublicAuthRequest("GET", "/api/auth/handoff"), true);
    assert.equal(isPublicAuthRequest("GET", "/api/auth/error"), true);
    assert.equal(isPublicAuthRequest("GET", "/api/auth/reset-password/abc123"), true);
    assert.equal(isPublicAuthRequest("HEAD", "/api/auth/verify-email"), true);
    assert.equal(isPublicAuthRequest("GET", "/api/auth/handoff/"), true);
  });

  it("refuses the endpoints that server actions wrap", () => {
    for (const path of [
      "/api/auth/sign-up/email",
      "/api/auth/sign-in/email",
      "/api/auth/delete-user",
      "/api/auth/request-password-reset",
      "/api/auth/reset-password",
      "/api/auth/send-verification-email",
      "/api/auth/update-user",
      "/api/auth/change-password",
      "/api/auth/change-email",
      "/api/auth/sign-out",
      "/api/auth/get-session",
      "/api/auth/list-sessions",
    ]) {
      assert.equal(isPublicAuthRequest("POST", path), false, `POST ${path}`);
      assert.equal(isPublicAuthRequest("GET", path), false, `GET ${path}`);
    }
  });

  it("refuses non-GET methods even on public paths", () => {
    assert.equal(isPublicAuthRequest("POST", "/api/auth/verify-email"), false);
    assert.equal(isPublicAuthRequest("POST", "/api/auth/reset-password/abc"), false);
  });

  it("refuses look-alike paths", () => {
    assert.equal(isPublicAuthRequest("GET", "/api/auth/reset-password/"), false);
    assert.equal(isPublicAuthRequest("GET", "/api/auth/reset-password/a/b"), false);
    assert.equal(isPublicAuthRequest("GET", "/api/auth/verify-email-x"), false);
    assert.equal(isPublicAuthRequest("GET", "/api/auth"), false);
  });
});
