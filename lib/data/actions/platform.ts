"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { forgetAuthFor, getPlatformAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { contactMessages, organizations, platformAuditLog, user } from "@/lib/db/schema";
import { requirePlatformAdmin, requirePlatformStaff } from "@/lib/data/dal/platform";
import { sendEmail } from "@/lib/email/send";
import { platformStaffInvitationEmail } from "@/lib/email/templates";
import { isPlatformPath, PLATFORM_HOME, PLATFORM_SET_PASSWORD, PLATFORM_SIGN_IN } from "@/lib/platform-paths";
import {
  deleteRefusal,
  STAFF_INVITE_TTL_MS,
  staffChangeRefusal,
  validateStaffInvite,
  validateSuspendReason,
  type StaffChange,
} from "@/lib/platform-rules";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { isPlatformRole, PLATFORM_ADMIN_ROLE, platformRoleLabel, type PlatformRole } from "@/lib/roles";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { getRootDomain, parseHost, rootOrigin } from "@/lib/tenant-host";
import type { ActionResult } from "@/lib/data/actions/tickets";

/**
 * Platform console actions (docs/multi-tenancy.md §10). Every change to an
 * organisation or a staff account is written to platform_audit_log.
 *
 * Admins and managers both run organisations and messages; only admins
 * delete organisations and manage staff (lib/roles.ts).
 */

const fail = (error: string): ActionResult<never> => ({ ok: false, error });

/** Every console page reads from the same data, so refresh them together. */
function refreshConsole() {
  revalidatePath(PLATFORM_HOME, "layout");
}

async function onRootDomain(): Promise<boolean> {
  return parseHost((await headers()).get("host"), getRootDomain()).kind === "root";
}

/* ------------------------------------------------------------------ */
/* Sign-in and passwords                                               */
/* ------------------------------------------------------------------ */

export interface PlatformSignInState {
  error: string | null;
  email: string;
}

export async function platformSignIn(
  _prev: PlatformSignInState,
  formData: FormData,
): Promise<PlatformSignInState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const requested = safeRedirectPath(String(formData.get("next") ?? ""));
  const next = requested && isPlatformPath(requested) ? requested : PLATFORM_HOME;

  if (!(await onRootDomain())) return { error: "Platform staff sign in on the main Handly site.", email };
  if (!email || !password) return { error: "Enter your email and password.", email };

  const limit = await rateLimit(await clientKey("platform-signin"), { limit: 5, windowMs: 15 * 60_000 });
  if (!limit.ok) return { error: "Too many attempts. Wait a few minutes and try again.", email };

  const requestHeaders = await headers();
  const auth = getPlatformAuth();
  let suspended = false;
  try {
    const result = await auth.api.signInEmail({ body: { email, password }, headers: requestHeaders });
    // Only accounts with no workspace reach this instance; the role is checked
    // too, so nothing but platform staff ever gets a console session.
    const [row] = await db
      .select({ role: user.role, suspendedAt: user.suspendedAt })
      .from(user)
      .where(and(isNull(user.organizationId), eq(user.id, result.user.id)))
      .limit(1);
    if (!row || !isPlatformRole(row.role) || row.suspendedAt) {
      suspended = Boolean(row?.suspendedAt);
      await auth.api.signOut({ headers: requestHeaders }).catch(() => {});
      throw new Error("not active platform staff");
    }
  } catch {
    return {
      error: suspended
        ? "This account is suspended. Ask a platform admin to restore it."
        : "That email and password combination is not valid.",
      email,
    };
  }

  redirect(next);
}

export async function platformSignOut(): Promise<void> {
  await getPlatformAuth().api.signOut({ headers: await headers() }).catch(() => {});
  redirect(PLATFORM_SIGN_IN);
}

/** "Forgot password" for platform staff. Never says whether the address exists. */
export async function platformRequestPasswordReset(email: string): Promise<ActionResult> {
  if (!(await onRootDomain())) return fail("Platform staff reset their password on the main Handly site.");
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return fail("Enter a valid email address.");

  const limit = await rateLimit(await clientKey("platform-reset"), { limit: 3, windowMs: 15 * 60_000 });
  if (!limit.ok) return fail("Too many reset requests. Try again later.");

  try {
    await getPlatformAuth().api.requestPasswordReset({
      body: { email: address, redirectTo: PLATFORM_SET_PASSWORD },
      headers: await headers(),
    });
  } catch {
    // Ignore: never reveal whether the address exists.
  }
  return { ok: true, data: undefined };
}

/** Sets a password from an invitation or reset link. */
export async function platformSetPassword(input: { token: string; password: string }): Promise<ActionResult> {
  if (!(await onRootDomain())) return fail("Open the link on the main Handly site.");
  const token = input.token?.trim() ?? "";
  if (!token) return fail("This link is invalid. Ask for a new one.");
  if (input.password.length < 12) return fail("Use at least 12 characters for your password.");

  try {
    await getPlatformAuth().api.resetPassword({
      body: { newPassword: input.password, token },
      headers: await headers(),
    });
  } catch {
    return fail("This link is invalid or has expired. Ask for a new one.");
  }
  return { ok: true, data: undefined };
}

/* ------------------------------------------------------------------ */
/* Organisations                                                       */
/* ------------------------------------------------------------------ */

async function findOrganization(id: string) {
  const [org] = await db
    .select({ id: organizations.id, slug: organizations.slug, name: organizations.name, status: organizations.status })
    .from(organizations)
    .where(eq(organizations.id, id))
    .limit(1);
  return org ?? null;
}

/**
 * Suspends an organisation: its subdomain shows the "suspended" page, nobody
 * can sign in, and every live session of its accounts is ended. Reversible.
 */
export async function suspendOrganization(organizationId: string, reasonInput: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformStaff();
  } catch {
    return fail("Only platform staff can suspend organisations.");
  }

  const check = validateSuspendReason(reasonInput);
  if (!check.ok) return fail(check.error);

  const org = await findOrganization(organizationId);
  if (!org) return fail("That organisation no longer exists.");
  if (org.status === "suspended") return fail("That organisation is already suspended.");

  await db.transaction(async (tx) => {
    await tx
      .update(organizations)
      .set({ status: "suspended", suspendedAt: new Date(), suspendedReason: check.reason, updatedAt: new Date() })
      .where(eq(organizations.id, organizationId));

    // End every live session in the workspace at once.
    await tx.execute(sql`
      delete from auth.session
      where user_id in (select id from auth."user" where organization_id = ${organizationId})
    `);

    await tx.insert(platformAuditLog).values({
      id: randomUUID(),
      actorId: actor.id,
      action: "org_suspended",
      organizationId,
      organizationSlug: org.slug,
      detail: { reason: check.reason },
    });
  });

  refreshConsole();
  return { ok: true, data: undefined };
}

/** Lifts a suspension. Members sign in again as before. */
export async function restoreOrganization(organizationId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformStaff();
  } catch {
    return fail("Only platform staff can restore organisations.");
  }

  const org = await findOrganization(organizationId);
  if (!org) return fail("That organisation no longer exists.");
  if (org.status === "active") return fail("That organisation is not suspended.");

  await db.transaction(async (tx) => {
    await tx
      .update(organizations)
      .set({ status: "active", suspendedAt: null, suspendedReason: null, updatedAt: new Date() })
      .where(eq(organizations.id, organizationId));

    await tx.insert(platformAuditLog).values({
      id: randomUUID(),
      actorId: actor.id,
      action: "org_restored",
      organizationId,
      organizationSlug: org.slug,
    });
  });

  refreshConsole();
  return { ok: true, data: undefined };
}

/**
 * Deletes a suspended organisation and everything it owns (tickets, replies,
 * files, accounts, sessions, AI history) through the cascading foreign keys.
 * The audit entry keeps the slug, and the subdomain stays unavailable to new
 * sign-ups for 30 days. Admins only: it cannot be undone.
 */
export async function deleteOrganization(organizationId: string, typedSlug: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformAdmin();
  } catch {
    return fail("Only platform admins can delete organisations.");
  }

  const org = await findOrganization(organizationId);
  if (!org) return fail("That organisation no longer exists.");
  const refusal = deleteRefusal(org, typedSlug);
  if (refusal) return fail(refusal);

  await db.transaction(async (tx) => {
    await tx.insert(platformAuditLog).values({
      id: randomUUID(),
      actorId: actor.id,
      action: "org_deleted",
      organizationId,
      organizationSlug: org.slug,
      detail: { name: org.name },
    });
    await tx.delete(organizations).where(eq(organizations.id, organizationId));
  });

  forgetAuthFor(organizationId);
  refreshConsole();
  redirect(`${PLATFORM_HOME}/organizations`);
}

/* ------------------------------------------------------------------ */
/* Contact messages                                                    */
/* ------------------------------------------------------------------ */

/** Marks a marketing contact-form message handled, or reopens it. */
export async function setMessageHandled(messageId: string, handled: boolean): Promise<ActionResult> {
  try {
    await requirePlatformStaff();
  } catch {
    return fail("Only platform staff can update messages.");
  }

  await db
    .update(contactMessages)
    .set({ handledAt: handled ? new Date() : null })
    .where(eq(contactMessages.id, messageId));

  refreshConsole();
  return { ok: true, data: undefined };
}

/* ------------------------------------------------------------------ */
/* Platform staff (admins only)                                        */
/* ------------------------------------------------------------------ */

const ADMINS_ONLY = "Only platform admins can manage staff.";

/**
 * Emails a staff member a link to choose their password. The link is a
 * Better Auth password-reset token, created through Better Auth's own
 * adapter so it is stored and checked exactly like a normal reset, but valid
 * for 7 days. Resetting creates the password login if there is none yet.
 */
async function sendSetPasswordLink(
  member: { id: string; name: string; email: string; role: PlatformRole },
  inviterName: string,
): Promise<boolean> {
  const token = randomBytes(24).toString("base64url");
  const context = await getPlatformAuth().$context;
  await context.internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: member.id,
    expiresAt: new Date(Date.now() + STAFF_INVITE_TTL_MS),
  });

  const link = `${rootOrigin(getRootDomain())}${PLATFORM_SET_PASSWORD}?token=${encodeURIComponent(token)}&welcome=1`;
  const result = await sendEmail({
    to: member.email,
    tag: "platform-staff-invitation",
    ...platformStaffInvitationEmail({
      inviterName,
      name: member.name,
      role: platformRoleLabel(member.role) as "Admin" | "Manager",
      link,
    }),
  });
  return result.ok;
}

/** Adds a platform admin or manager and emails them a link to choose a password. */
export async function inviteStaff(input: { name: string; email: string; role: string }): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformAdmin();
  } catch {
    return fail(ADMINS_ONLY);
  }

  const check = validateStaffInvite(input);
  if (!check.ok) return fail(check.error);

  const [existing] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(isNull(user.organizationId), eq(user.email, check.email)))
    .limit(1);
  if (existing) return fail("That email already has a platform account.");

  const member = { id: randomUUID(), name: check.name, email: check.email, role: check.role };
  await db.transaction(async (tx) => {
    await tx.insert(user).values({
      id: member.id,
      organizationId: null,
      name: member.name,
      email: member.email,
      // They prove the address by opening the emailed link.
      emailVerified: true,
      role: member.role,
    });
    await tx.insert(platformAuditLog).values({
      id: randomUUID(),
      actorId: actor.id,
      action: "staff_invited",
      detail: { name: member.name, email: member.email, role: member.role },
    });
  });

  const sent = await sendSetPasswordLink(member, actor.name);
  refreshConsole();
  if (!sent) return fail(`${member.name} was added, but the email didn't send. Use "Resend invitation".`);
  return { ok: true, data: undefined };
}

async function findStaff(id: string) {
  const [row] = await db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role, suspendedAt: user.suspendedAt })
    .from(user)
    .where(and(isNull(user.organizationId), eq(user.id, id)))
    .limit(1);
  if (!row || !isPlatformRole(row.role)) return null;
  return { ...row, role: row.role, suspended: row.suspendedAt !== null };
}

async function countActiveAdmins(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(user)
    .where(and(isNull(user.organizationId), eq(user.role, PLATFORM_ADMIN_ROLE), isNull(user.suspendedAt)));
  return row?.n ?? 0;
}

/** Applies one staff change after the rules allow it, and records it. */
async function changeStaff(targetId: string, change: StaffChange): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformAdmin();
  } catch {
    return fail(ADMINS_ONLY);
  }

  const target = await findStaff(targetId);
  if (!target) return fail("That staff account no longer exists.");
  const refusal = staffChangeRefusal({
    actorId: actor.id,
    target,
    activeAdmins: await countActiveAdmins(),
    change,
  });
  if (refusal) return fail(refusal);

  await db.transaction(async (tx) => {
    if (change.kind === "role") {
      await tx.update(user).set({ role: change.role, updatedAt: new Date() }).where(eq(user.id, target.id));
    } else if (change.kind === "suspend") {
      await tx.update(user).set({ suspendedAt: new Date(), updatedAt: new Date() }).where(eq(user.id, target.id));
      // Out of the console at once.
      await tx.execute(sql`delete from auth.session where user_id = ${target.id}`);
    } else {
      await tx.update(user).set({ suspendedAt: null, updatedAt: new Date() }).where(eq(user.id, target.id));
    }

    await tx.insert(platformAuditLog).values({
      id: randomUUID(),
      actorId: actor.id,
      action:
        change.kind === "role" ? "staff_role_changed" : change.kind === "suspend" ? "staff_suspended" : "staff_restored",
      detail: {
        name: target.name,
        email: target.email,
        role: change.kind === "role" ? change.role : target.role,
        ...(change.kind === "role" ? { from: target.role } : {}),
      },
    });
  });

  refreshConsole();
  return { ok: true, data: undefined };
}

export async function setStaffRole(targetId: string, role: string): Promise<ActionResult> {
  if (!isPlatformRole(role)) return fail("Choose Admin or Manager.");
  return changeStaff(targetId, { kind: "role", role });
}

export async function suspendStaff(targetId: string): Promise<ActionResult> {
  return changeStaff(targetId, { kind: "suspend" });
}

export async function restoreStaff(targetId: string): Promise<ActionResult> {
  return changeStaff(targetId, { kind: "restore" });
}

/** Sends a new set-password link to someone who hasn't used theirs. */
export async function resendStaffInvitation(targetId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformAdmin();
  } catch {
    return fail(ADMINS_ONLY);
  }
  const target = await findStaff(targetId);
  if (!target) return fail("That staff account no longer exists.");
  if (target.suspended) return fail("Restore the account before sending a new link.");

  const sent = await sendSetPasswordLink(target, actor.name);
  return sent ? { ok: true, data: undefined } : fail("The email didn't send. Try again in a moment.");
}
