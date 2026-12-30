import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { notifications, user } from "@/lib/db/schema";
import type { NotificationTone } from "@/lib/view-types";
import { isStaff, normaliseRole, STAFF_ROLES } from "@/lib/roles";

/**
 * Notification fan-out.
 *
 * Every notification is created here so the recipient's destination is decided
 * in one place: a customer's copy of an event links into `/dashboard/...`,
 * staff's into `/admin/...`. Before this existed, links were hard-coded per
 * call-site and staff could receive a `/dashboard/` link they had no access
 * to (the customer layout redirects staff to `/admin`).
 */

/**
 * The caller's transaction. Lookups use it too: taking a second pooled
 * connection while holding a row lock could leave every connection waiting.
 */
type NotifyTx = Pick<typeof db, "insert" | "select">;

export interface NotifyArgs {
  /** The workspace the event happened in; recipients outside it are ignored. */
  organizationId: string;
  /** Nulls (e.g. a deleted customer) are skipped. */
  userIds: (string | null)[];
  title: string;
  body: string;
  /** Ticket display id, used to build a role-appropriate link. */
  ticketId: string;
  tone?: NotificationTone;
}

/** Never notify someone about their own action. */
function dedupe(ids: (string | null | undefined)[], excludeId: string): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].filter(
    (id) => id !== excludeId,
  );
}

/**
 * Inserts one notification per recipient, choosing the link by role.
 * Runs inside the caller's transaction so it commits with the event.
 */
export async function notifyUsers(
  tx: NotifyTx,
  args: NotifyArgs & { actorId: string },
): Promise<void> {
  const recipients = dedupe(args.userIds, args.actorId);
  if (recipients.length === 0) return;

  // One query to learn who is staff, so links point somewhere reachable.
  const rows = await tx
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(and(eq(user.organizationId, args.organizationId), inArray(user.id, recipients)));

  if (rows.length === 0) return;

  await tx.insert(notifications).values(
    rows.map((row) => ({
      id: randomUUID(),
      organizationId: args.organizationId,
      userId: row.id,
      title: args.title,
      body: args.body,
      href: isStaff(normaliseRole(row.role))
        ? `/admin/tickets/${args.ticketId}`
        : `/dashboard/tickets/${args.ticketId}`,
      tone: args.tone ?? "info",
      read: false,
      createdAt: new Date(),
    })),
  );
}

/** Ids of the workspace's active staff, for broadcasts like "a new ticket arrived". */
export async function staffIds(tx: Pick<typeof db, "select">, organizationId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.organizationId, organizationId),
        inArray(user.role, [...STAFF_ROLES]),
        isNull(user.suspendedAt),
      ),
    );
  return rows.map((r) => r.id);
}
