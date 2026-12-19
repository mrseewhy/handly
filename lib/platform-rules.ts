/**
 * Rules for the super-admin console's destructive actions
 * (docs/multi-tenancy.md §10). Pure, so they are unit-tested.
 */

import { isPlatformRole, PLATFORM_ADMIN_ROLE, type PlatformRole } from "./roles.ts";

export type ReasonCheck = { ok: true; reason: string } | { ok: false; error: string };

/** A suspension needs a short reason: it is shown in the console and kept in the audit log. */
export function validateSuspendReason(input: string): ReasonCheck {
  const reason = input.trim().replace(/\s+/g, " ");
  if (reason.length < 3) return { ok: false, error: "Give a short reason (at least 3 characters)." };
  if (reason.length > 200) return { ok: false, error: "Keep the reason under 200 characters." };
  return { ok: true, reason };
}

/**
 * Why an organisation cannot be deleted yet, or null when it can.
 *
 * Deletion removes every ticket, account and file the workspace owns and
 * cannot be undone, so it takes two deliberate steps: suspend first (which
 * already locks everyone out and is reversible), then type the subdomain.
 */
export function deleteRefusal(
  organization: { slug: string; status: "active" | "suspended" },
  typedSlug: string,
): string | null {
  if (organization.status !== "suspended") return "Suspend the organisation before deleting it.";
  if (typedSlug.trim().toLowerCase() !== organization.slug) {
    return `Type "${organization.slug}" to confirm.`;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Platform staff                                                      */
/* ------------------------------------------------------------------ */

/** How long a staff invitation's set-password link stays valid. */
export const STAFF_INVITE_TTL_MS = 7 * 24 * 60 * 60_000;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type StaffInviteCheck =
  | { ok: true; name: string; email: string; role: PlatformRole }
  | { ok: false; error: string };

/** Validates and normalises the invite form. */
export function validateStaffInvite(input: { name: string; email: string; role: string }): StaffInviteCheck {
  const name = input.name.trim().replace(/\s+/g, " ");
  const email = input.email.trim().toLowerCase();
  if (name.length < 2) return { ok: false, error: "Enter their name." };
  if (name.length > 80) return { ok: false, error: "Keep the name under 80 characters." };
  if (!EMAIL.test(email)) return { ok: false, error: "Enter a valid email address." };
  if (!isPlatformRole(input.role)) return { ok: false, error: "Choose Admin or Manager." };
  return { ok: true, name, email, role: input.role };
}

export type StaffChange = { kind: "role"; role: PlatformRole } | { kind: "suspend" } | { kind: "restore" };

/**
 * Why an admin can't make this change to a staff account, or null when they
 * can. Nobody changes or suspends their own account (so nobody locks
 * themselves out by accident), and the console always keeps one active admin,
 * or nobody could manage staff again without database access.
 */
export function staffChangeRefusal(input: {
  actorId: string;
  target: { id: string; role: PlatformRole; suspended: boolean };
  activeAdmins: number;
  change: StaffChange;
}): string | null {
  const { actorId, target, activeAdmins, change } = input;
  if (target.id === actorId) {
    return change.kind === "role" ? "You can't change your own role." : "You can't suspend your own account.";
  }

  const removesAnAdmin =
    target.role === PLATFORM_ADMIN_ROLE &&
    !target.suspended &&
    ((change.kind === "role" && change.role !== PLATFORM_ADMIN_ROLE) || change.kind === "suspend");
  if (removesAnAdmin && activeAdmins <= 1) return "The console needs at least one active admin.";

  if (change.kind === "role" && change.role === target.role) return "They already have that role.";
  if (change.kind === "suspend" && target.suspended) return "That account is already suspended.";
  if (change.kind === "restore" && !target.suspended) return "That account isn't suspended.";
  return null;
}
