import "server-only";

import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { invitations, user } from "@/lib/db/schema";
import { requirePeopleManager } from "@/lib/data/dal/session";
import { getTenant } from "@/lib/data/dal/tenant";
import { invitationProblem, invitationTokenHash } from "@/lib/invitations";
import { normaliseRole, type AssignableStaffRole } from "@/lib/roles";

export interface InvitationView {
  id: string;
  email: string;
  role: AssignableStaffRole;
  invitedByName: string | null;
  expiresAt: string;
}

/** Open (not accepted, not expired) invitations for this workspace. Owner or admin only. */
export async function listOpenInvitations(): Promise<InvitationView[]> {
  const { organizationId } = await requirePeopleManager();
  const rows = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      invitedByName: user.name,
      expiresAt: invitations.expiresAt,
    })
    .from(invitations)
    .leftJoin(
      user,
      and(eq(user.organizationId, invitations.organizationId), eq(user.id, invitations.invitedBy)),
    )
    .where(
      and(
        eq(invitations.organizationId, organizationId),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .orderBy(asc(invitations.createdAt));

  return rows.map((r) => ({
    ...r,
    role: r.role === "admin" ? "admin" : "agent",
    expiresAt: r.expiresAt.toISOString(),
  }));
}

export type InvitationLookup =
  | { status: "invalid" }
  | { status: "accepted" | "expired"; workspace: string }
  | {
      status: "open";
      id: string;
      workspace: string;
      email: string;
      role: AssignableStaffRole;
      /** Whether the invited address already has an account in this workspace. */
      existingAccount: { id: string; role: ReturnType<typeof normaliseRole> } | null;
    };

/**
 * The invitation behind a link, in this request's workspace only. A token
 * from another workspace looks exactly like an unknown one.
 */
export async function findInvitationByToken(token: string): Promise<InvitationLookup> {
  const tenant = await getTenant();
  if (!tenant || tenant.status !== "active" || !token) return { status: "invalid" };

  const [invitation] = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.organizationId, tenant.id),
        eq(invitations.tokenHash, invitationTokenHash(token)),
      ),
    )
    .limit(1);
  if (!invitation) return { status: "invalid" };

  const problem = invitationProblem(invitation);
  if (problem) return { status: problem, workspace: tenant.name };

  const [existing] = await db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(and(eq(user.organizationId, tenant.id), eq(user.email, invitation.email)))
    .limit(1);

  return {
    status: "open",
    id: invitation.id,
    workspace: tenant.name,
    email: invitation.email,
    role: invitation.role === "admin" ? "admin" : "agent",
    existingAccount: existing ? { id: existing.id, role: normaliseRole(existing.role) } : null,
  };
}
