/**
 * Unit tests for host → tenant resolution and subdomain rules.
 * See docs/multi-tenancy.md §3–4.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getRootDomain,
  hostnameOf,
  parseHost,
  protocolFor,
  RESERVED_SUBDOMAINS,
  rootOrigin,
  tenantOrigin,
  validateSubdomain,
} from "../lib/tenant-host.ts";

const PROD = "handly.com";
const DEV = "localhost:3000";

describe("parseHost", () => {
  it("recognises the root domain, with or without a port", () => {
    assert.deepEqual(parseHost("handly.com", PROD), { kind: "root" });
    assert.deepEqual(parseHost("handly.com:443", PROD), { kind: "root" });
    assert.deepEqual(parseHost("localhost:3000", DEV), { kind: "root" });
    // The port is ignored: e2e runs the dev server on another port.
    assert.deepEqual(parseHost("localhost:3300", DEV), { kind: "root" });
  });

  it("recognises www separately so it can be redirected", () => {
    assert.deepEqual(parseHost("www.handly.com", PROD), { kind: "www" });
  });

  it("extracts the tenant slug from a single label", () => {
    assert.deepEqual(parseHost("acme.handly.com", PROD), { kind: "tenant", slug: "acme" });
    assert.deepEqual(parseHost("acme.localhost:3000", DEV), { kind: "tenant", slug: "acme" });
    assert.deepEqual(parseHost("north-wind.handly.com", PROD), {
      kind: "tenant",
      slug: "north-wind",
    });
  });

  it("normalises case and a trailing dot", () => {
    assert.deepEqual(parseHost("ACME.Handly.COM", PROD), { kind: "tenant", slug: "acme" });
    assert.deepEqual(parseHost("acme.handly.com.", PROD), { kind: "tenant", slug: "acme" });
    assert.deepEqual(parseHost("acme.handly.com", "Handly.com"), { kind: "tenant", slug: "acme" });
  });

  it("rejects nested subdomains instead of treating them as one tenant", () => {
    assert.deepEqual(parseHost("a.acme.handly.com", PROD), { kind: "invalid" });
  });

  it("rejects reserved and malformed subdomains", () => {
    for (const host of [
      "api.handly.com",
      "admin.handly.com",
      "platform.handly.com",
      "ab.handly.com", // too short
      "-acme.handly.com",
      "acme-.handly.com",
      "ac--me.handly.com",
      "ac_me.handly.com",
    ]) {
      assert.deepEqual(parseHost(host, PROD), { kind: "invalid" }, host);
    }
  });

  it("rejects hosts outside the root domain, including look-alikes", () => {
    for (const host of [
      "evil.com",
      "acme.evil.com",
      "evilhandly.com", // suffix without the dot
      "acme.handly.com.evil.com",
      "127.0.0.1:3000",
      "[::1]:3000",
      "",
    ]) {
      assert.deepEqual(parseHost(host, PROD), { kind: "invalid" }, host);
    }
    assert.deepEqual(parseHost(null, PROD), { kind: "invalid" });
    assert.deepEqual(parseHost(undefined, PROD), { kind: "invalid" });
  });
});

describe("validateSubdomain", () => {
  it("accepts and normalises good subdomains", () => {
    assert.deepEqual(validateSubdomain("acme"), { ok: true, slug: "acme" });
    assert.deepEqual(validateSubdomain("  Acme-Support "), { ok: true, slug: "acme-support" });
    assert.deepEqual(validateSubdomain("a1b"), { ok: true, slug: "a1b" });
    assert.deepEqual(validateSubdomain("a".repeat(30)), { ok: true, slug: "a".repeat(30) });
  });

  it("enforces length", () => {
    assert.equal(validateSubdomain("ab").ok, false);
    assert.equal(validateSubdomain("a".repeat(31)).ok, false);
  });

  it("enforces the character rules", () => {
    for (const bad of ["acme corp", "acme_corp", "acme.corp", "-acme", "acme-", "ac--me", "acmé"]) {
      assert.equal(validateSubdomain(bad).ok, false, bad);
    }
  });

  it("refuses every reserved name", () => {
    for (const name of RESERVED_SUBDOMAINS) {
      // Reserved names shorter than the minimum fail on length instead; either
      // way they must never be accepted.
      assert.equal(validateSubdomain(name).ok, false, name);
    }
  });

  it("explains why a subdomain was refused", () => {
    const result = validateSubdomain("api");
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.reason, /reserved/i);
  });
});

describe("origins", () => {
  it("uses http only for localhost roots", () => {
    assert.equal(protocolFor(DEV), "http");
    assert.equal(protocolFor("app.localhost:3000"), "http");
    assert.equal(protocolFor(PROD), "https");
  });

  it("builds root and tenant origins with the port kept", () => {
    assert.equal(rootOrigin(PROD), "https://handly.com");
    assert.equal(rootOrigin(DEV), "http://localhost:3000");
    assert.equal(tenantOrigin("acme", PROD), "https://acme.handly.com");
    assert.equal(tenantOrigin("acme", DEV), "http://acme.localhost:3000");
  });

  it("strips ports and trailing dots from hostnames", () => {
    assert.equal(hostnameOf("Acme.Handly.com.:8443"), "acme.handly.com");
    assert.equal(hostnameOf("[::1]:3000"), "[::1]");
  });
});

describe("getRootDomain", () => {
  it("reads ROOT_DOMAIN, falls back to localhost outside production, and fails in production", () => {
    const saved = { root: process.env.ROOT_DOMAIN, env: process.env.NODE_ENV };
    const env = process.env as Record<string, string | undefined>;
    try {
      env.ROOT_DOMAIN = "Handly.com";
      assert.equal(getRootDomain(), "handly.com");

      delete env.ROOT_DOMAIN;
      env.NODE_ENV = "development";
      assert.equal(getRootDomain(), "localhost:3000");

      env.NODE_ENV = "production";
      assert.throws(() => getRootDomain(), /ROOT_DOMAIN is not set/);
    } finally {
      env.ROOT_DOMAIN = saved.root;
      env.NODE_ENV = saved.env;
      if (saved.root === undefined) delete env.ROOT_DOMAIN;
      if (saved.env === undefined) delete env.NODE_ENV;
    }
  });
});
