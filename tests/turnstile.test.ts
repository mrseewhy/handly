/**
 * Unit tests for Turnstile verification (lib/turnstile/verify.ts), with
 * Cloudflare's siteverify replaced by a fake.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TEST_SECRET, TEST_SITE_KEY, turnstileConfig, verifyTurnstile, type TurnstileConfig } from "../lib/turnstile/verify.ts";

const live: TurnstileConfig = { siteKey: "0x4AAA-real", secret: "0x4AAA-secret", production: true };
const dev: TurnstileConfig = { ...live, production: false };
const request = { token: "token-from-widget", action: "register" as const, hostname: "handly.com", remoteip: "203.0.113.9" };

/** A fake siteverify that answers `body` and records what it was sent. */
function siteverify(body: unknown, status = 200) {
  const calls: URLSearchParams[] = [];
  const impl = (async (_url: string, init: RequestInit) => {
    calls.push(init.body as URLSearchParams);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("verifyTurnstile", () => {
  it("passes a valid token for the right action and host, sending secret, token and IP", async () => {
    const fake = siteverify({ success: true, action: "register", hostname: "handly.com" });
    assert.deepEqual(await verifyTurnstile(request, live, fake.impl), { ok: true });
    const sent = fake.calls[0];
    assert.equal(sent.get("secret"), live.secret);
    assert.equal(sent.get("response"), "token-from-widget");
    assert.equal(sent.get("remoteip"), "203.0.113.9");
  });

  it("refuses missing, empty and oversized tokens without calling Cloudflare", async () => {
    const fake = siteverify({ success: true });
    for (const token of [undefined, null, "", 42, "x".repeat(2049)]) {
      const result = await verifyTurnstile({ ...request, token }, live, fake.impl);
      assert.equal(result.ok, false, String(token));
    }
    assert.equal(fake.calls.length, 0);
  });

  it("refuses when Cloudflare says no", async () => {
    const fake = siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] });
    const result = await verifyTurnstile(request, live, fake.impl);
    assert.deepEqual(result, { ok: false, reason: "rejected: timeout-or-duplicate" });
  });

  it("refuses a token issued for another form or another site", async () => {
    const otherAction = siteverify({ success: true, action: "signup", hostname: "handly.com" });
    assert.equal((await verifyTurnstile(request, live, otherAction.impl)).ok, false);

    const otherHost = siteverify({ success: true, action: "register", hostname: "evil.example" });
    assert.equal((await verifyTurnstile(request, live, otherHost.impl)).ok, false);

    // A token from one workspace's form is not valid on another workspace's.
    const otherWorkspace = siteverify({ success: true, action: "signup", hostname: "globex.handly.com" });
    const onAcme = { ...request, action: "signup" as const, hostname: "acme.handly.com" };
    assert.equal((await verifyTurnstile(onAcme, live, otherWorkspace.impl)).ok, false);
  });

  it("fails closed on network errors, error statuses and when unconfigured", async () => {
    const down = (async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    assert.equal((await verifyTurnstile(request, live, down)).ok, false);
    assert.equal((await verifyTurnstile(request, live, siteverify({}, 500).impl)).ok, false);
    assert.equal((await verifyTurnstile(request, null, siteverify({ success: true }).impl)).ok, false);
  });

  it("accepts test-key results outside production only", async () => {
    const testing = { success: true, hostname: "example.com", metadata: { result_with_testing_key: true } };
    assert.deepEqual(await verifyTurnstile(request, dev, siteverify(testing).impl), { ok: true });
    assert.deepEqual(await verifyTurnstile(request, live, siteverify(testing).impl), {
      ok: false,
      reason: "test-key result in production",
    });
  });
});

describe("turnstileConfig", () => {
  it("uses the configured keys anywhere", () => {
    assert.deepEqual(turnstileConfig({ NODE_ENV: "production", TURNSTILE_SITE_KEY: "s", TURNSTILE_SECRET: "x" }), {
      siteKey: "s",
      secret: "x",
      production: true,
    });
  });

  it("falls back to Cloudflare's test keys outside production", () => {
    assert.deepEqual(turnstileConfig({ NODE_ENV: "development" }), {
      siteKey: TEST_SITE_KEY,
      secret: TEST_SECRET,
      production: false,
    });
  });

  it("returns nothing in production without keys, so sign-up refuses", () => {
    assert.equal(turnstileConfig({ NODE_ENV: "production" }), null);
    assert.equal(turnstileConfig({ NODE_ENV: "production", TURNSTILE_SITE_KEY: "only-site-key" }), null);
  });
});
