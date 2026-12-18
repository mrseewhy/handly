import { createHash, randomBytes } from "node:crypto";
import { ASSIGNABLE_STAFF_ROLES, type AssignableStaffRole } from "./roles.ts";

/**
 * Staff invitation rules (docs/multi-tenancy.md §5.5). Pure, so it is
 * unit-tested; the server actions live in lib/data/actions/invitations.ts.
 *
 * Staff join by invitation only: an owner or admin invites an email address
 * as an admin or agent, and the link in the invitation lets that person
 * create their account (or upgrade the one they already have).
 */

/** How long an invitation link stays valid. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60_000;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A new random invitation token (256 bits, URL-safe). Only its hash is stored. */
export function newInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What the database stores in place of the token (invitations.token_hash). */
export function invitationTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type InvitationCheck =
  | { ok: true; email: string; role: AssignableStaffRole }
  | { ok: false; error: string };

/** Validates and normalises what an owner or admin typed into the invite form. */
export function validateInvitation(input: { email: string; role: string }): InvitationCheck {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) return { ok: false, error: "Enter a valid email address." };
  if (!(ASSIGNABLE_STAFF_ROLES as readonly string[]).includes(input.role)) {
    return { ok: false, error: "Choose admin or agent." };
  }
  return { ok: true, email, role: input.role as AssignableStaffRole };
}

/** Why an invitation can no longer be used, or null when it can. */
export function invitationProblem(
  invitation: { acceptedAt: Date | null; expiresAt: Date },
  now = new Date(),
): "accepted" | "expired" | null {
  if (invitation.acceptedAt) return "accepted";
  if (invitation.expiresAt.getTime() <= now.getTime()) return "expired";
  return null;
}
