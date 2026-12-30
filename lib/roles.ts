/**
 * Roles inside a workspace and what each may do (docs/multi-tenancy.md §6).
 *
 * | Capability                                   | Owner | Admin | Agent | Customer |
 * |----------------------------------------------|:-----:|:-----:|:-----:|:--------:|
 * | Create and view own tickets, reply           |   ✓   |   ✓   |   ✓   |    ✓     |
 * | View all tickets, reply, internal notes, AI  |   ✓   |   ✓   |   ✓   |          |
 * | See their own activity (My activity)         |   ✓   |   ✓   |   ✓   |    ✓     |
 * | Manage customers and the team                |   ✓   |   ✓   |       |          |
 * | See everyone's activity (Workspace activity) |   ✓   |   ✓   |       |          |
 * | Transfer ownership, delete the workspace     |   ✓   |       |       |          |
 *
 * Pure module: used by the DAL, server actions and client components alike.
 */

export const ROLES = ["owner", "admin", "agent", "customer"] as const;
export type Role = (typeof ROLES)[number];

/** The roles that work the queue. */
export const STAFF_ROLES: readonly Role[] = ["owner", "admin", "agent"];

/** Roles an owner or admin can give a teammate. Ownership is transferred, never assigned. */
export const ASSIGNABLE_STAFF_ROLES = ["admin", "agent"] as const;
export type AssignableStaffRole = (typeof ASSIGNABLE_STAFF_ROLES)[number];

/** Anything unknown or missing is treated as the least privileged role. */
export function normaliseRole(value: string | null | undefined): Role {
  return (ROLES as readonly string[]).includes(value ?? "") ? (value as Role) : "customer";
}

/** Owner, admin and agent: the staff area, every ticket, internal notes, AI. */
export function isStaff(role: Role): boolean {
  return STAFF_ROLES.includes(role);
}

/** Owner and admin: customers and the team. */
export function canManagePeople(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function roleLabel(role: Role): string {
  return { owner: "Owner", admin: "Admin", agent: "Agent", customer: "Customer" }[role];
}

/** Where someone lands after signing in. */
export function landingPathFor(role: Role): "/admin" | "/dashboard" {
  return isStaff(role) ? "/admin" : "/dashboard";
}

/**
 * Platform staff (the console at /admin/platform on the root domain). Not
 * workspace roles: these accounts have no workspace (organization_id is null)
 * and can sign in only on the root domain. docs/multi-tenancy.md §10.
 *
 * | Capability                                         | Admin | Manager |
 * |----------------------------------------------------|:-----:|:-------:|
 * | See the overview, organisations, messages          |   ✓   |    ✓    |
 * | See their own activity (My activity)               |   ✓   |    ✓    |
 * | Suspend and restore organisations                  |   ✓   |    ✓    |
 * | Delete organisations                               |   ✓   |         |
 * | Handle contact messages                            |   ✓   |    ✓    |
 * | Invite staff, change their role, suspend them      |   ✓   |         |
 * | See everyone's activity (Platform activity)        |   ✓   |         |
 *
 * Organisations (the companies with workspaces) are the platform's customers;
 * their own people have the workspace roles above.
 */
export const PLATFORM_ADMIN_ROLE = "platform_admin";
export const PLATFORM_MANAGER_ROLE = "platform_manager";
export const PLATFORM_ROLES = [PLATFORM_ADMIN_ROLE, PLATFORM_MANAGER_ROLE] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export function isPlatformRole(value: string | null | undefined): value is PlatformRole {
  return (PLATFORM_ROLES as readonly string[]).includes(value ?? "");
}

/** Admins only: deleting an organisation is permanent. */
export function canDeleteOrganizations(role: PlatformRole): boolean {
  return role === PLATFORM_ADMIN_ROLE;
}

/** Admins only: invite platform staff, change their role, suspend them. */
export function canManagePlatformStaff(role: PlatformRole): boolean {
  return role === PLATFORM_ADMIN_ROLE;
}

export function platformRoleLabel(role: PlatformRole): string {
  return role === PLATFORM_ADMIN_ROLE ? "Admin" : "Manager";
}
