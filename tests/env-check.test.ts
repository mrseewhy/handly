/**
 * Unit tests for the production configuration check (lib/env-check.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { productionConfigProblems } from "../lib/env-check.ts";

const complete = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://db/handly",
  BETTER_AUTH_SECRET: "x".repeat(44),
  ROOT_DOMAIN: "handly.com",
  TURNSTILE_SITE_KEY: "0x4-site",
  TURNSTILE_SECRET: "0x4-secret",
  EMAIL_DRIVER: "resend",
  RESEND_API_KEY: "re_123",
  EMAIL_FROM: "Handly <support@handly.com>",
  CRON_SECRET: "c".repeat(32),
};

describe("productionConfigProblems", () => {
  it("is happy with a complete production configuration", () => {
    assert.deepEqual(productionConfigProblems(complete), []);
  });

  it("checks nothing outside production", () => {
    assert.deepEqual(productionConfigProblems({ NODE_ENV: "development" }), []);
  });

  it("names each missing or unsafe setting", () => {
    const problems = productionConfigProblems({
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: "short",
      ROOT_DOMAIN: "localhost:3000",
      EMAIL_DRIVER: "resend",
      DISABLE_RATE_LIMIT: "1",
    });
    for (const expected of [
      /DATABASE_URL/,
      /at least 32 characters/,
      /localhost/,
      /TURNSTILE/,
      /RESEND_API_KEY and EMAIL_FROM/,
      /CRON_SECRET/,
      /DISABLE_RATE_LIMIT/,
    ]) {
      assert.ok(problems.some((p) => expected.test(p)), `expected a problem matching ${expected}`);
    }
  });

  it("warns when email only goes to the log", () => {
    const problems = productionConfigProblems({ ...complete, EMAIL_DRIVER: undefined });
    assert.deepEqual(problems, [
      'EMAIL_DRIVER is not "resend": invitations, resets and confirmations are only written to the log.',
    ]);
  });
});
