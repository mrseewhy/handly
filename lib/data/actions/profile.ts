"use server";

import { revalidateTenantPath } from "@/lib/data/revalidate";
import { headers } from "next/headers";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { requireActor } from "@/lib/data/dal/session";
import { auth } from "@/lib/auth";
import type { ActionResult } from "@/lib/data/actions/tickets";

/**
 * Updates the signed-in user's profile.
 *
 * Email is intentionally not editable here: changing a sign-in identity needs
 * a verification round-trip, which is not built yet.
 */
export async function updateProfile(input: { name: string }): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireActor();
  } catch {
    return { ok: false, error: "You must be signed in." };
  }

  const name = input.name?.trim() ?? "";
  if (name.length < 2) {
    return { ok: false, error: "Enter your full name (at least 2 characters)." };
  }
  if (name.length > 80) {
    return { ok: false, error: "Names are limited to 80 characters." };
  }

  await db
    .update(user)
    .set({ name, updatedAt: new Date() })
    .where(eq(user.id, actor.id));

  // The shell shows the name, so refresh the areas that render it.
  await revalidateTenantPath("/dashboard/settings");
  await revalidateTenantPath("/dashboard");
  await revalidateTenantPath("/admin");

  return { ok: true, data: undefined };
}

/**
 * Changes the signed-in user's password.
 *
 * Better Auth verifies the current password itself, so a stolen session alone
 * cannot rotate the credential. Other sessions are revoked so a compromised
 * device is logged out.
 */
export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<ActionResult> {
  try {
    await requireActor();
  } catch {
    return { ok: false, error: "You must be signed in." };
  }

  if (!input.currentPassword) {
    return { ok: false, error: "Enter your current password." };
  }
  if (input.newPassword.length < 12) {
    return { ok: false, error: "Use at least 12 characters for your new password." };
  }
  if (input.currentPassword === input.newPassword) {
    return { ok: false, error: "Choose a password different from your current one." };
  }

  try {
    await auth.api.changePassword({
      body: {
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        revokeOtherSessions: true,
      },
      headers: await headers(),
    });
  } catch {
    return { ok: false, error: "That current password is not correct." };
  }

  return { ok: true, data: undefined };
}

/**
 * Deletes the signed-in user's own account.
 *
 * Refused while they have tickets still in progress, so nothing an agent is
 * working on loses its customer. Resolved and closed tickets are kept: since
 * migration 0005, `tickets.creator_id` is set to null on delete instead of
 * cascading, so the support history survives with its name/email snapshot.
 */
export async function deleteOwnAccount(input: {
  password: string;
}): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireActor();
  } catch {
    return { ok: false, error: "You must be signed in." };
  }

  if (!input.password) return { ok: false, error: "Enter your password to confirm." };

  const { tickets, user } = await import("@/lib/db/schema");
  const [{ n: active }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tickets)
    .where(
      and(
        eq(tickets.creatorId, actor.id),
        notInArray(tickets.status, ["resolved", "closed"]),
      ),
    );

  if (active > 0) {
    return {
      ok: false,
      error:
        active === 1
          ? "You still have an open ticket, so we cannot delete your account yet. Wait for it to be resolved, or ask us to close it."
          : `You still have ${active} open tickets. Wait for them to be resolved, or ask us to close them, before deleting your account.`,
    };
  }

  // Before migration 0005 the foreign key cascaded, so deleting the account
  // would silently delete the customer's ticket history. Refuse rather than
  // lose data if the database has not been migrated yet.
  const ownsAny = await db
    .select({ id: tickets.id })
    .from(tickets)
    .where(eq(tickets.creatorId, actor.id))
    .limit(1);
  if (ownsAny.length > 0 && !(await ticketsSurviveAccountDeletion())) {
    console.error(
      "[profile] refusing account deletion: run `npm run db:migrate` (migration 0005) first.",
    );
    return {
      ok: false,
      error: "We cannot delete accounts with ticket history right now. Contact support.",
    };
  }

  try {
    await auth.api.deleteUser({
      body: { password: input.password },
      headers: await headers(),
    });
  } catch {
    return { ok: false, error: "That password is not correct." };
  }

  // Belt and braces: Better Auth removes sessions; clear our own user row's
  // dependent notifications if anything is left behind.
  await db.delete(user).where(eq(user.id, actor.id)).catch(() => {});

  return { ok: true, data: undefined };
}

/** True once migration 0005 has made tickets.creator_id nullable (ON DELETE SET NULL). */
async function ticketsSurviveAccountDeletion(): Promise<boolean> {
  const result = await db.execute<{ is_nullable: string }>(sql`
    select is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'tickets' and column_name = 'creator_id'
  `);
  return result.rows[0]?.is_nullable === "YES";
}
