/**
 * Unit tests for organisation sign-up, staff invitations and handoff tokens
 * (step 5 of docs/multi-tenancy.md).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HANDOFF_TTL_MS, handoffIdentifier, handoffUrl, newHandoffToken } from "../lib/auth/handoff-token.ts";
import {
  INVITATION_TTL_MS,
  invitationProblem,
  invitationTokenHash,
  newInvitationToken,
  validateInvitation,
} from "../lib/invitations.ts";
import { suggestSubdomain, validateRegistration } from "../lib/registration.ts";

const good = {
  organizationName: "  Acme   Corp ",
  subdomain: "Acme-Corp",
  name: " Jane  Doe ",
  email: " Jane@Acme.COM ",
  password: "a-long-enough-password",
};

describe("validateRegistration", () => {
  it("normalises a valid sign-up", () => {
    const result = validateRegistration(good);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.value, {
        organizationName: "Acme Corp",
        slug: "acme-corp",
        name: "Jane Doe",
        email: "jane@acme.com",
        password: "a-long-enough-password",
      });
    }
  });

  it("reports every bad field at once", () => {
    const result = validateRegistration({
      organizationName: "A",
      subdomain: "api",
      name: "J",
      email: "not-an-email",
      password: "short",
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.deepEqual(Object.keys(result.fieldErrors).sort(), [
        "email",
        "name",
        "organizationName",
        "password",
        "subdomain",
      ]);
      assert.match(result.fieldErrors.subdomain!, /reserved/i);
    }
  });

  it("caps password length", () => {
    const result = validateRegistration({ ...good, password: "x".repeat(129) });
    assert.equal(result.ok, false);
  });
});

describe("suggestSubdomain", () => {
  it("turns a company name into a usable subdomain", () => {
    assert.equal(suggestSubdomain("Acme Corp."), "acme-corp");
    assert.equal(suggestSubdomain("  Café  Olé & Sons  "), "cafe-ole-sons");
    assert.equal(suggestSubdomain("---"), "");
    assert.equal(suggestSubdomain("A".repeat(40)).length, 30);
  });

  it("never ends in a hyphen after truncation", () => {
    const name = `${"a".repeat(29)} b`; // the cut lands right after the hyphen
    assert.equal(suggestSubdomain(name).endsWith("-"), false);
  });
});

describe("invitations", () => {
  it("accepts admin and agent only, and normalises the email", () => {
    assert.deepEqual(validateInvitation({ email: " Sam@Example.com ", role: "agent" }), {
      ok: true,
      email: "sam@example.com",
      role: "agent",
    });
    assert.equal(validateInvitation({ email: "sam@example.com", role: "owner" }).ok, false);
    assert.equal(validateInvitation({ email: "sam@example.com", role: "customer" }).ok, false);
    assert.equal(validateInvitation({ email: "nope", role: "admin" }).ok, false);
  });

  it("stores a hash, never the token", () => {
    const token = newInvitationToken();
    assert.notEqual(invitationTokenHash(token), token);
    assert.equal(invitationTokenHash(token), invitationTokenHash(token));
    assert.notEqual(newInvitationToken(), token);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  });

  it("knows when an invitation can no longer be used", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const later = new Date(now.getTime() + INVITATION_TTL_MS);
    assert.equal(invitationProblem({ acceptedAt: null, expiresAt: later }, now), null);
    assert.equal(invitationProblem({ acceptedAt: now, expiresAt: later }, now), "accepted");
    assert.equal(invitationProblem({ acceptedAt: null, expiresAt: now }, now), "expired");
  });
});

describe("handoff tokens", () => {
  it("are random, URL-safe and stored only as a hash", () => {
    const token = newHandoffToken();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(newHandoffToken(), token);
    assert.match(handoffIdentifier(token), /^handoff:[0-9a-f]{64}$/);
    assert.equal(handoffIdentifier(token).includes(token), false);
  });

  it("build the handoff URL on the workspace origin", () => {
    const url = new URL(handoffUrl("http://acme.localhost:3000", "tok", "/admin"));
    assert.equal(url.origin, "http://acme.localhost:3000");
    assert.equal(url.pathname, "/api/auth/handoff");
    assert.equal(url.searchParams.get("token"), "tok");
    assert.equal(url.searchParams.get("to"), "/admin");
  });

  it("live for minutes, not hours", () => {
    assert.ok(HANDOFF_TTL_MS <= 5 * 60_000);
  });
});
