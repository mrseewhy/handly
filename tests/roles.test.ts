/**
 * Unit tests for workspace roles and permissions (lib/roles.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canManagePeople,
  isStaff,
  landingPathFor,
  normaliseRole,
  roleLabel,
  ROLES,
} from "../lib/roles.ts";

describe("roles", () => {
  it("treats unknown and missing roles as customer", () => {
    for (const value of [null, undefined, "", "superuser", "ADMIN", "platform_admin"]) {
      assert.equal(normaliseRole(value), "customer", String(value));
    }
    for (const role of ROLES) assert.equal(normaliseRole(role), role);
  });

  it("gives the staff area to owner, admin and agent only", () => {
    assert.deepEqual(
      ROLES.filter(isStaff),
      ["owner", "admin", "agent"],
    );
  });

  it("lets only owners and admins manage people", () => {
    assert.deepEqual(ROLES.filter(canManagePeople), ["owner", "admin"]);
  });

  it("lands staff in /admin and customers in /dashboard", () => {
    assert.equal(landingPathFor("owner"), "/admin");
    assert.equal(landingPathFor("agent"), "/admin");
    assert.equal(landingPathFor("customer"), "/dashboard");
  });

  it("labels every role", () => {
    assert.deepEqual(ROLES.map(roleLabel), ["Owner", "Admin", "Agent", "Customer"]);
  });
});
