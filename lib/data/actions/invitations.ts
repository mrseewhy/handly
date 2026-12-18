"use server";

import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLog, invitations, user } from "@/lib/db/schema";
import { createPasswordAccount, issueHandoffToken } from "@/lib/data/accounts";
import { findInvitationByToken } from "@/lib/data/dal/invitations";
import { getActor, requirePeopleManager } from "@/lib/data/dal/session";
import { getTenant } from "@/lib/data/dal/tenant";
import { revalidateTenantPath } from "@/lib/data/revalidate";
import { handoffUrl } from "@/lib/auth/handoff-token";
import {
  INVITATION_TTL_MS,
  invitationTokenHash,
  newInvitationToken,
  validateInvitation,
} from "@/lib/invitations";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { PASSWORD_MIN_LENGTH } from "@/lib/registration";
import { isStaff, normaliseRole, roleLabel } from "@/lib/roles";
import { workspaceOrigin } from "@/lib/domains/address";
import { emailDriver, sendEmail } from "@/lib/email/send";
import { invitationEmail } from "@/lib/email/templates";
import type { ActionResult } from "@/lib/data/actions/tickets";

/**
 * Staff invitations (docs/multi-tenancy.md §5.5).
 *
 * There is no email provider yet, so the link is returned to the inviter to
 * pass on (shown once: only its hash is stored) and written to the server log,
 * like password-reset links. Replace the log line with a send when a provider
 * is added.
 */

/** Invites an email address to the team as an admin or agent. Owner or admin only. */
export async function createInvitation(input: {
  email: string;
  role: string;
}): Promise<ActionResult<{ link: string; email: string; emailed: boolean }>> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return { ok: false, error: "Only owners and admins can invite teammates." };
  }

  const check = validateInvitation(input);
  if (!check.ok) return { ok: false, error: check.error };

  const tenant = await getTenant();
  if (!tenant) return { ok: false, error: "This workspace is not available." };

  // Already on the team: nothing to invite.
  const [existing] = await db
    .select({ role: user.role })
    .from(user)
    .where(and(eq(user.organizationId, actor.organizationId), eq(user.email, check.email)))
    .limit(1);
  if (existing && isStaff(normaliseRole(existing.role))) {
    return { ok: false, error: "That person is already on the team." };
  }

  const token = newInvitationToken();
  await db.transaction(async (tx) => {
    // A new invitation replaces any open one for the same address.
    await tx
      .delete(invitations)
      .where(
        and(
          eq(invitations.organizationId, actor.organizationId),
          eq(invitations.email, check.email),
          isNull(invitations.acceptedAt),
        ),
      );

    await tx.insert(invitations).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      email: check.email,
      role: check.role,
      tokenHash: invitationTokenHash(token),
      invitedBy: actor.id,
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
    });

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "admin",
      action: `invited as ${roleLabel(check.role)}:`,
      target: check.email,
      href: "/admin/admins",
      createdAt: new Date(),
    });
  });

  const link = `${await workspaceOrigin(tenant.slug)}/invite/${token}`;
  const sent = await sendEmail({
    to: check.email,
    tag: "invitation",
    ...invitationEmail({ workspace: tenant.name, inviterName: actor.name, role: check.role, link }),
  });
  // With the "log" sender nothing reaches an inbox: the inviter passes the link on.
  const emailed = sent.ok && emailDriver() !== "log";

  await revalidateTenantPath("/admin/admins");
  await revalidateTenantPath("/admin/activity");
  return { ok: true, data: { link, email: check.email, emailed } };
}

/** Cancels an open invitation. Owner or admin only. */
export async function revokeInvitation(invitationId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return { ok: false, error: "Only owners and admins can revoke invitations." };
  }

  await db
    .delete(invitations)
    .where(
      and(
        eq(invitations.organizationId, actor.organizationId),
        eq(invitations.id, invitationId),
        isNull(invitations.acceptedAt),
      ),
    );

  await revalidateTenantPath("/admin/admins");
  return { ok: true, data: undefined };
}

export interface AcceptState {
  error: string | null;
  /**
   * Where the browser should go next: the handoff link that signs the new
   * account in. Returned rather than redirect()ed: a server-action redirect to
   * a same-origin URL can be followed by Next on the server, which would spend
   * the single-use token in a request that is not the browser's.
   */
  redirectTo?: string;
}

/**
 * Accepts an invitation by creating a new account (name + password), then
 * signs the person in through the handoff endpoint on this same host.
 */
export async function acceptInvitationNewAccount(
  _prev: AcceptState,
  formData: FormData,
): Promise<AcceptState> {
  const token = String(formData.get("token") ?? "");
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const password = String(formData.get("password") ?? "");

  if (name.length < 2 || name.length > 80) return { error: "Enter your full name." };
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { error: `Use at least ${PASSWORD_MIN_LENGTH} characters for your password.` };
  }

  const limit = await rateLimit(await clientKey("accept-invite"), { limit: 10, windowMs: 15 * 60_000 });
  if (!limit.ok) return { error: "Too many attempts. Try again later." };

  const invitation = await findInvitationByToken(token);
  if (invitation.status !== "open") return { error: "This invitation can no longer be used." };
  if (invitation.existingAccount) {
    return { error: "An account with this email already exists. Sign in to accept." };
  }

  const tenant = await getTenant();
  if (!tenant) return { error: "This workspace is not available." };

  let handoff: string;
  try {
    handoff = await db.transaction(async (tx) => {
      // Claim the invitation first; a second, concurrent use finds it taken.
      const claimed = await tx
        .update(invitations)
        .set({ acceptedAt: new Date() })
        .where(
          and(
            eq(invitations.organizationId, tenant.id),
            eq(invitations.id, invitation.id),
            isNull(invitations.acceptedAt),
          ),
        )
        .returning({ id: invitations.id });
      if (claimed.length === 0) throw new Error("already accepted");

      const userId = await createPasswordAccount(tx, {
        organizationId: tenant.id,
        name,
        email: invitation.email,
        password,
        role: invitation.role,
        // The invitation link was sent to this address.
        emailVerified: true,
      });

      await tx.insert(activityLog).values({
        id: randomUUID(),
        organizationId: tenant.id,
        actorId: userId,
        actorName: name,
        kind: "admin",
        action: `joined the team as ${roleLabel(invitation.role)}:`,
        target: invitation.email,
        href: "/admin/admins",
        createdAt: new Date(),
      });

      return issueHandoffToken(tx, userId);
    });
  } catch {
    return { error: "This invitation can no longer be used." };
  }

  // The handoff runs on the host the person is on, so the new session's
  // cookie belongs to the address they will keep using.
  return { error: null, redirectTo: handoffUrl(await workspaceOrigin(tenant.slug), handoff, "/admin") };
}

/**
 * Accepts an invitation with the account the person is signed in to. The
 * account's email must match the invitation, so a link forwarded to someone
 * else cannot raise their access.
 */
export async function acceptInvitationAsSignedIn(token: string): Promise<ActionResult> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Sign in to accept this invitation." };

  const invitation = await findInvitationByToken(token);
  if (invitation.status !== "open") return { ok: false, error: "This invitation can no longer be used." };
  if (invitation.email !== actor.email.toLowerCase()) {
    return { ok: false, error: `This invitation is for ${invitation.email}. Sign in with that account.` };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invitations.organizationId, actor.organizationId), eq(invitations.id, invitation.id)));

    // Never lower anyone: an owner or admin who accepts an agent invite keeps their role.
    if (!isStaff(actor.role) || (actor.role === "agent" && invitation.role === "admin")) {
      await tx
        .update(user)
        .set({ role: invitation.role, updatedAt: new Date() })
        .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, actor.id)));
    }

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "admin",
      action: `joined the team as ${roleLabel(invitation.role)}:`,
      target: invitation.email,
      href: "/admin/admins",
      createdAt: new Date(),
    });
  });

  await revalidateTenantPath("/admin/admins");
  return { ok: true, data: undefined };
}
