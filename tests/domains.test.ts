/**
 * Unit tests for custom domain rules and DNS verification (lib/domains/rules.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  cnameMatches,
  cnameTarget,
  hostWithRootPort,
  validateCustomDomain,
  verifyDomainDns,
} from "../lib/domains/rules.ts";

const PROD = { production: true };
const DEV = { production: false };

describe("validateCustomDomain", () => {
  it("accepts and normalises a subdomain of the company's own domain", () => {
    assert.deepEqual(validateCustomDomain(" Support.Acme.COM ", "handly.com", PROD), {
      ok: true,
      hostname: "support.acme.com",
    });
    assert.deepEqual(validateCustomDomain("https://help.acme.co.uk/tickets?x=1", "handly.com", PROD), {
      ok: true,
      hostname: "help.acme.co.uk",
    });
  });

  it("refuses bare domains, IP addresses and malformed names", () => {
    for (const bad of ["acme.com", "localhost", "10.0.0.1", "1.2.3.4", "-x.acme.com", "a..b.com", "has space.acme.com", ""]) {
      assert.equal(validateCustomDomain(bad, "handly.com", PROD).ok, false, bad);
    }
    assert.match(
      (validateCustomDomain("acme.com", "handly.com", PROD) as { error: string }).error,
      /subdomain/i,
    );
  });

  it("refuses Handly's own domain in production", () => {
    for (const bad of ["acme.handly.com", "x.acme.handly.com"]) {
      const result = validateCustomDomain(bad, "handly.com", PROD);
      assert.equal(result.ok, false, bad);
      assert.match((result as { error: string }).error, /reserved for workspaces/);
    }
  });

  it("allows deeper *.localhost names in development only, for testing", () => {
    assert.equal(validateCustomDomain("desk.acmecorp.localhost", "localhost:3000", DEV).ok, true);
    assert.equal(validateCustomDomain("desk.acmecorp.localhost", "localhost:3000", PROD).ok, false);
  });
});

describe("DNS verification", () => {
  const target = "custom.handly.com";
  const resolveTo = (...records: string[]) => async () => records;
  const failWith = (code: string) => async () => {
    throw Object.assign(new Error(code), { code });
  };

  it("passes when a CNAME points at the target (case and trailing dot ignored)", async () => {
    assert.deepEqual(await verifyDomainDns("support.acme.com", target, resolveTo("Custom.Handly.com."), PROD), { ok: true });
  });

  it("explains a wrong record", async () => {
    const result = await verifyDomainDns("support.acme.com", target, resolveTo("elsewhere.example.net"), PROD);
    assert.equal(result.ok, false);
    assert.match((result as { error: string }).error, /elsewhere\.example\.net, not custom\.handly\.com/);
  });

  it("explains a missing record and lookup failures", async () => {
    const missing = await verifyDomainDns("support.acme.com", target, failWith("ENODATA"), PROD);
    assert.match((missing as { error: string }).error, /No CNAME record/);
    const broken = await verifyDomainDns("support.acme.com", target, failWith("ETIMEOUT"), PROD);
    assert.match((broken as { error: string }).error, /ETIMEOUT/);
  });

  it("skips the lookup for *.localhost outside production", async () => {
    let called = false;
    const result = await verifyDomainDns(
      "desk.acmecorp.localhost",
      target,
      async () => {
        called = true;
        return [];
      },
      DEV,
    );
    assert.deepEqual(result, { ok: true });
    assert.equal(called, false);
  });

  it("matches CNAME records exactly", () => {
    assert.equal(cnameMatches(["custom.handly.com"], "custom.handly.com"), true);
    assert.equal(cnameMatches(["custom.handly.com.evil.com"], "custom.handly.com"), false);
    assert.equal(cnameMatches([], "custom.handly.com"), false);
  });
});

describe("addresses", () => {
  it("targets custom.<root> unless configured", () => {
    assert.equal(cnameTarget("handly.com", undefined), "custom.handly.com");
    assert.equal(cnameTarget("localhost:3000", undefined), "custom.localhost");
    assert.equal(cnameTarget("handly.com", "Edge.Example.net"), "edge.example.net");
  });

  it("adds the development port to a hostname", () => {
    assert.equal(hostWithRootPort("desk.acme.localhost", "localhost:3000"), "desk.acme.localhost:3000");
    assert.equal(hostWithRootPort("support.acme.com", "handly.com"), "support.acme.com");
  });
});
