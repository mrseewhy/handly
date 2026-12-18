import "server-only";

import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLog, notifications, user } from "@/lib/db/schema";
import { requireActor, requirePeopleManager, requireStaff } from "@/lib/data/dal/session";
import { normaliseRole, STAFF_ROLES } from "@/lib/roles";
import { makePage, parsePage, type Page } from "@/lib/pagination";
import type { Person } from "@/lib/view-types";

/* ------------------------------------------------------------------ */
/* Activity log                                                        */
/* ------------------------------------------------------------------ */

export type ActivityKind =
  | "ticket_created"
  | "reply"
  | "status_change"
  | "assignment"
  | "admin"
  | "auth"
  | "user_admin";

export interface ActivityView {
  id: string;
  actorId: string;
  actorName: string;
  at: string;
  action: string;
  target: string;
  href?: string;
  kind: ActivityKind;
}

function toActivity(row: typeof activityLog.$inferSelect): ActivityView {
  return {
    id: row.id,
    actorId: row.actorId ?? "",
    actorName: row.actorName,
    at: row.createdAt.toISOString(),
    action: row.action,
    target: row.target,
    href: row.href ?? undefined,
    kind: row.kind,
  };
}

/** Full audit trail, paginated — admin only. */
export async function listActivity(pageParam?: string | string[]): Promise<Page<ActivityView>> {
  const { organizationId } = await requireStaff();
  const params = parsePage(pageParam, 50);
  const inWorkspace = eq(activityLog.organizationId, organizationId);

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(activityLog)
      .where(inWorkspace)
      .orderBy(desc(activityLog.createdAt))
      .limit(params.pageSize)
      .offset(params.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(activityLog).where(inWorkspace),
  ]);

  return makePage(rows.map(toActivity), countRow?.n ?? 0, params);
}

/** Activity entries authored by the signed-in user. */
export async function listMyActivity(limit = 50): Promise<ActivityView[]> {
  const actor = await requireActor();
  const rows = await db
    .select()
    .from(activityLog)
    .where(and(eq(activityLog.organizationId, actor.organizationId), eq(activityLog.actorId, actor.id)))
    .orderBy(desc(activityLog.createdAt))
    .limit(limit);
  return rows.map(toActivity);
}

/* ------------------------------------------------------------------ */
/* Admin: people management                                            */
/* ------------------------------------------------------------------ */

export type PersonStatus = "active" | "invited" | "suspended";

/** Reuse the shared view type so server and client cannot drift apart. */
export type PersonView = Person;

export interface PersonProfile extends Person {
  /** Job title, shown under the name in the admin list. */
  title?: string;
}

interface PersonQueryRow {
  id: string;
  name: string;
  email: string;
  role: string | null;
  suspendedAt: Date | null;
  createdAt: Date;
  lastSeenAt: Date | null;
  ticketCount: number;
}

function toPerson(row: PersonQueryRow): PersonView {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: normaliseRole(row.role),
    initials: row.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] ?? "")
      .join("")
      .toUpperCase(),
    joinedAt: row.createdAt.toISOString(),
    status: row.suspendedAt ? "suspended" : "active",
    ticketCount: row.ticketCount,
    lastSeenAt: row.lastSeenAt?.toISOString(),
  };
}

const personColumns = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  suspendedAt: user.suspendedAt,
  createdAt: user.createdAt,
  // Qualified by hand: in a single-table select Drizzle prints ${user.id} as a
  // bare "id", which inside these subqueries meant s.id / t.id, so every count
  // was 0 and nobody had ever been seen.
  // Raw SQL comes back as a string; map it to a Date like a real column.
  lastSeenAt: sql<Date | null>`(select max(s.created_at) from auth.session s where s.user_id = "user"."id")`.mapWith(
    (value: string | Date | null) => (value ? new Date(value) : null),
  ),
  ticketCount: sql<number>`(select count(*)::int from tickets t where t.organization_id = "user"."organization_id" and t.creator_id = "user"."id")`,
};

/** Customer accounts — admin only. */
/** Customers of this workspace (owner or admin only). */
export async function listCustomers(): Promise<PersonView[]> {
  const { organizationId } = await requirePeopleManager();
  const rows = await db
    .select(personColumns)
    .from(user)
    .where(
      and(
        eq(user.organizationId, organizationId),
        sql`coalesce(${user.role}, 'customer') not in ('owner', 'admin', 'agent')`,
      ),
    )
    .orderBy(desc(user.createdAt));
  return rows.map(toPerson);
}

/** Admin accounts — admin only. */
/** The workspace's team: owner, admins and agents (owner or admin only). */
export async function listTeam(): Promise<PersonView[]> {
  const { organizationId } = await requirePeopleManager();
  const rows = await db
    .select(personColumns)
    .from(user)
    .where(and(eq(user.organizationId, organizationId), inArray(user.role, [...STAFF_ROLES])))
    .orderBy(asc(user.createdAt));
  return rows.map(toPerson);
}

/** Staff a ticket can be assigned to: every active teammate (any staff member). */
export async function listAssignableStaff(): Promise<{ id: string; name: string }[]> {
  const { organizationId } = await requireStaff();
  return db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(
      and(
        eq(user.organizationId, organizationId),
        inArray(user.role, [...STAFF_ROLES]),
        isNull(user.suspendedAt),
      ),
    )
    .orderBy(asc(user.name));
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export type NotificationTone = "info" | "success" | "warning" | "danger";

export interface NotificationView {
  id: string;
  title: string;
  body: string;
  href: string;
  tone: NotificationTone;
  read: boolean;
  at: string;
}

const toNotification = (row: typeof notifications.$inferSelect): NotificationView => ({
  id: row.id,
  title: row.title,
  body: row.body,
  href: row.href,
  tone: row.tone,
  read: row.read,
  at: row.createdAt.toISOString(),
});

/** Notifications for the signed-in user, newest first. */
export async function listNotifications(limit = 20): Promise<NotificationView[]> {
  const actor = await requireActor();
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.organizationId, actor.organizationId), eq(notifications.userId, actor.id)))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  return rows.map(toNotification);
}

/** Unread badge count for the signed-in user. */
export async function countUnreadNotifications(): Promise<number> {
  const actor = await requireActor();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(
      and(
        eq(notifications.organizationId, actor.organizationId),
        eq(notifications.userId, actor.id),
        eq(notifications.read, false),
      ),
    );
  return row?.n ?? 0;
}
