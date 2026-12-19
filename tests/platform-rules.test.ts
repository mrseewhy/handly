/**
 * Unit tests for the super-admin console's rules (lib/platform-rules.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deleteRefusal, staffChangeRefusal, validateStaffInvite, validateSuspendReason } from "../lib/platform-rules.ts";
import {
  legacyPlatformRedirect,
  isPlatformPath,
  PLATFORM_HOME,
} from "../lib/platform-paths.ts";
import { canManagePlatformStaff, isPlatformRole, platformRoleLabel } from "../lib/roles.ts";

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

describe("platform roles", () => {
  it("knows admin and manager, and nothing else", () => {
    assert.equal(isPlatformRole("platform_admin"), true);
    assert.equal(isPlatformRole("platform_manager"), true);
    for (const other of ["owner", "admin", "customer", "", null, undefined]) {
      assert.equal(isPlatformRole(other), false, String(other));
    }
  });

  it("lets only admins manage staff", () => {
    assert.equal(canManagePlatformStaff("platform_admin"), true);
    assert.equal(canManagePlatformStaff("platform_manager"), false);
    assert.equal(platformRoleLabel("platform_manager"), "Manager");
  });
});

describe("validateStaffInvite", () => {
  it("normalises a valid invite", () => {
    assert.deepEqual(validateStaffInvite({ name: "  Sam   Lee ", email: " Sam@Example.com ", role: "platform_manager" }), {
      ok: true,
      name: "Sam Lee",
      email: "sam@example.com",
      role: "platform_manager",
    });
  });

  it("refuses a missing name, a bad email and a workspace role", () => {
    assert.equal(validateStaffInvite({ name: "S", email: "s@example.com", role: "platform_admin" }).ok, false);
    assert.equal(validateStaffInvite({ name: "Sam", email: "not-an-email", role: "platform_admin" }).ok, false);
    assert.equal(validateStaffInvite({ name: "Sam", email: "s@example.com", role: "owner" }).ok, false);
  });
});

describe("staffChangeRefusal", () => {
  const admin = { id: "a2", role: "platform_admin" as const, suspended: false };
  const manager = { id: "m1", role: "platform_manager" as const, suspended: false };

  it("stops you changing or suspending yourself", () => {
    const self = { ...admin, id: "me" };
    assert.match(staffChangeRefusal({ actorId: "me", target: self, activeAdmins: 3, change: { kind: "suspend" } })!, /own account/);
    assert.match(
      staffChangeRefusal({ actorId: "me", target: self, activeAdmins: 3, change: { kind: "role", role: "platform_manager" } })!,
      /own role/,
    );
  });

  it("keeps at least one active admin", () => {
    assert.match(staffChangeRefusal({ actorId: "me", target: admin, activeAdmins: 1, change: { kind: "suspend" } })!, /one active admin/);
    assert.match(
      staffChangeRefusal({ actorId: "me", target: admin, activeAdmins: 1, change: { kind: "role", role: "platform_manager" } })!,
      /one active admin/,
    );
    assert.equal(staffChangeRefusal({ actorId: "me", target: admin, activeAdmins: 2, change: { kind: "suspend" } }), null);
  });

  it("allows ordinary changes and refuses no-ops", () => {
    assert.equal(
      staffChangeRefusal({ actorId: "me", target: manager, activeAdmins: 1, change: { kind: "role", role: "platform_admin" } }),
      null,
    );
    assert.match(
      staffChangeRefusal({ actorId: "me", target: manager, activeAdmins: 1, change: { kind: "role", role: "platform_manager" } })!,
      /already/,
    );
    assert.match(staffChangeRefusal({ actorId: "me", target: manager, activeAdmins: 1, change: { kind: "restore" } })!, /isn't suspended/);
    assert.equal(
      staffChangeRefusal({ actorId: "me", target: { ...manager, suspended: true }, activeAdmins: 1, change: { kind: "restore" } }),
      null,
    );
  });
});

describe("platform paths", () => {
  it("moves the old /platform address under /admin", () => {
    assert.equal(legacyPlatformRedirect("/platform"), PLATFORM_HOME);
    assert.equal(legacyPlatformRedirect("/platform/organizations/x"), "/admin/platform/organizations/x");
    assert.equal(legacyPlatformRedirect("/platforms"), null);
    assert.equal(legacyPlatformRedirect("/pricing"), null);
  });

  it("only accepts console paths as a sign-in destination", () => {
    assert.equal(isPlatformPath("/admin/platform"), true);
    assert.equal(isPlatformPath("/admin/platform/staff"), true);
    assert.equal(isPlatformPath("/admin/platformx"), false);
    assert.equal(isPlatformPath("/register"), false);
  });
});
