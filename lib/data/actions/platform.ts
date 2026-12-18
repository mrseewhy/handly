"use server";

import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { forgetAuthFor, getPlatformAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { contactMessages, organizations, platformAuditLog } from "@/lib/db/schema";
import { requirePlatformAdmin } from "@/lib/data/dal/platform";
import { deleteRefusal, validateSuspendReason } from "@/lib/platform-rules";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { PLATFORM_ADMIN_ROLE } from "@/lib/roles";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { getRootDomain, parseHost } from "@/lib/tenant-host";
import type { ActionResult } from "@/lib/data/actions/tickets";

/**
 * Super-admin console actions (docs/multi-tenancy.md §10). Every change to an
 * organisation is written to platform_audit_log.
 */

const fail = (error: string): ActionResult<never> => ({ ok: false, error });

/* ------------------------------------------------------------------ */
/* Sign-in                                                             */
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
  const next = safeRedirectPath(String(formData.get("next") ?? "")) ?? "/platform";

  const requestHeaders = await headers();
  if (parseHost(requestHeaders.get("host"), getRootDomain()).kind !== "root") {
    return { error: "Platform staff sign in on the main Handly site.", email };
  }
  if (!email || !password) return { error: "Enter your email and password.", email };

  const limit = await rateLimit(await clientKey("platform-signin"), { limit: 5, windowMs: 15 * 60_000 });
  if (!limit.ok) return { error: "Too many attempts. Wait a few minutes and try again.", email };

  const auth = getPlatformAuth();
  try {
    const result = await auth.api.signInEmail({ body: { email, password }, headers: requestHeaders });
    // Only accounts with no workspace reach this instance; the role is checked
    // too, so nothing but platform staff ever gets a console session.
    if ((result.user as { role?: string | null }).role !== PLATFORM_ADMIN_ROLE) {
      await auth.api.signOut({ headers: requestHeaders }).catch(() => {});
      throw new Error("not platform staff");
    }
  } catch {
    return { error: "That email and password combination is not valid.", email };
  }

  redirect(next.startsWith("/platform") ? next : "/platform");
}

export async function platformSignOut(): Promise<void> {
  await getPlatformAuth().api.signOut({ headers: await headers() }).catch(() => {});
  redirect("/platform/sign-in");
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

function refreshConsole(organizationId?: string) {
  revalidatePath("/platform");
  revalidatePath("/platform/audit");
  if (organizationId) revalidatePath(`/platform/organizations/${organizationId}`);
}

/**
 * Suspends an organisation: its subdomain shows the "suspended" page, nobody
 * can sign in, and every live session of its accounts is ended. Reversible.
 */
export async function suspendOrganization(organizationId: string, reasonInput: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformAdmin();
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

  refreshConsole(organizationId);
  return { ok: true, data: undefined };
}

/** Lifts a suspension. Members sign in again as before. */
export async function restoreOrganization(organizationId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformAdmin();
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

  refreshConsole(organizationId);
  return { ok: true, data: undefined };
}

/**
 * Deletes a suspended organisation and everything it owns (tickets, replies,
 * files, accounts, sessions, AI history) through the cascading foreign keys.
 * The audit entry keeps the slug, and the subdomain stays unavailable to new
 * sign-ups for 30 days.
 */
export async function deleteOrganization(organizationId: string, typedSlug: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePlatformAdmin();
  } catch {
    return fail("Only platform staff can delete organisations.");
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
  redirect("/platform");
}

/* ------------------------------------------------------------------ */
/* Contact messages                                                    */
/* ------------------------------------------------------------------ */

/** Marks a marketing contact-form message handled, or reopens it. */
export async function setMessageHandled(messageId: string, handled: boolean): Promise<ActionResult> {
  try {
    await requirePlatformAdmin();
  } catch {
    return fail("Only platform staff can update messages.");
  }

  await db
    .update(contactMessages)
    .set({ handledAt: handled ? new Date() : null })
    .where(eq(contactMessages.id, messageId));

  revalidatePath("/platform/messages");
  return { ok: true, data: undefined };
}
