import "server-only";

import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLog, notifications, user } from "@/lib/db/schema";
import { requireActor, requirePeopleManager, requireStaff } from "@/lib/data/dal/session";
import { canManagePeople, normaliseRole, STAFF_ROLES } from "@/lib/roles";
import { containsPattern, DEFAULT_PAGE_SIZE, makePage, parsePage, type Page } from "@/lib/pagination";
import { ACTIVE_STATUSES } from "@/lib/ticket-config";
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

/**
 * Workspace activity: everything everyone in the workspace did, newest first.
 * Owners and admins only; `personId` narrows it to one person.
 */
export async function listActivity(
  pageParam?: string | string[],
  personId?: string,
): Promise<Page<ActivityView>> {
  const { organizationId } = await requirePeopleManager();
  const params = parsePage(pageParam, 50);
  const where = personId
    ? and(eq(activityLog.organizationId, organizationId), eq(activityLog.actorId, personId))
    : eq(activityLog.organizationId, organizationId);

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(activityLog)
      .where(where)
      .orderBy(desc(activityLog.createdAt))
      .limit(params.pageSize)
      .offset(params.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(activityLog).where(where),
  ]);

  return makePage(rows.map(toActivity), countRow?.n ?? 0, params);
}

/** People who appear in the workspace's activity, for its person filter. Owners and admins only. */
export async function listActivityPeople(): Promise<Array<{ id: string; name: string }>> {
  const { organizationId } = await requirePeopleManager();
  return db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(
      and(
        eq(user.organizationId, organizationId),
        sql`exists (select 1 from activity_log a
          where a.organization_id = ${organizationId} and a.actor_id = "user"."id")`,
      ),
    )
    .orderBy(asc(user.name));
}

/** My activity: what the signed-in person did, paged. Nobody else's. */
export async function listMyActivityPage(pageParam?: string | string[]): Promise<Page<ActivityView>> {
  const actor = await requireActor();
  const params = parsePage(pageParam, 50);
  const where = and(eq(activityLog.organizationId, actor.organizationId), eq(activityLog.actorId, actor.id));

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(activityLog)
      .where(where)
      .orderBy(desc(activityLog.createdAt))
      .limit(params.pageSize)
      .offset(params.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(activityLog).where(where),
  ]);

  return makePage(rows.map(toActivity), countRow?.n ?? 0, params);
}

/**
 * The staff dashboard's "Recent activity": the whole workspace's for owners
 * and admins, the person's own for agents (who don't see workspace activity).
 */
export async function listDashboardActivity(
  limit = 6,
): Promise<{ scope: "workspace" | "mine"; items: ActivityView[] }> {
  const actor = await requireStaff();
  const scope = canManagePeople(actor.role) ? "workspace" : "mine";
  const rows = await db
    .select()
    .from(activityLog)
    .where(
      scope === "workspace"
        ? eq(activityLog.organizationId, actor.organizationId)
        : and(eq(activityLog.organizationId, actor.organizationId), eq(activityLog.actorId, actor.id)),
    )
    .orderBy(desc(activityLog.createdAt))
    .limit(limit);
  return { scope, items: rows.map(toActivity) };
}

/** Activity entries authored by the signed-in user (the customer dashboard's summary). */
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
  assignedCount?: number;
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
    assignedCount: row.assignedCount,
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

/** Team rows also count the active tickets assigned to each person (the Team page's "Open assigned"). */
const teamColumns = {
  ...personColumns,
  // Qualified by hand, like the columns above.
  assignedCount: sql<number>`(select count(*)::int from tickets t
    where t.organization_id = "user"."organization_id" and t.assignee_id = "user"."id"
    and t.status::text in (${sql.join(
      ACTIVE_STATUSES.map((s) => sql`${s}`),
      sql`, `,
    )}))`,
};

export interface PeopleQuery {
  /** Matches name or email, anywhere, case-insensitive. Empty: everyone. */
  q?: string;
  page?: string | string[];
  pageSize?: number;
}

/** Name or email contains the search, with wildcards taken literally. */
function matchesSearch(q: string | undefined) {
  if (!q) return undefined;
  const pattern = containsPattern(q);
  return or(ilike(user.name, pattern), ilike(user.email, pattern));
}

async function pageOfPeople(
  where: SQL | undefined,
  orderBy: SQL | SQL[],
  query: PeopleQuery,
  columns: typeof personColumns | typeof teamColumns = personColumns,
): Promise<Page<PersonView>> {
  const params = parsePage(query.page, query.pageSize ?? DEFAULT_PAGE_SIZE);
  const [rows, [countRow]] = await Promise.all([
    db
      .select(columns)
      .from(user)
      .where(where)
      .orderBy(...(Array.isArray(orderBy) ? orderBy : [orderBy]))
      .limit(params.pageSize)
      .offset(params.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(user).where(where),
  ]);
  return makePage(rows.map(toPerson), countRow?.n ?? 0, params);
}

/** Customers of this workspace, newest first, paged and searchable (owner or admin only). */
export async function listCustomers(query: PeopleQuery = {}): Promise<Page<PersonView>> {
  const { organizationId } = await requirePeopleManager();
  return pageOfPeople(
    and(
      eq(user.organizationId, organizationId),
      sql`coalesce(${user.role}, 'customer') not in ('owner', 'admin', 'agent')`,
      matchesSearch(query.q),
    ),
    desc(user.createdAt),
    query,
  );
}

/** The workspace's team (owner, admins, agents), oldest first, paged and searchable (owner or admin only). */
export async function listTeam(query: PeopleQuery = {}): Promise<Page<PersonView>> {
  const { organizationId } = await requirePeopleManager();
  return pageOfPeople(
    and(eq(user.organizationId, organizationId), inArray(user.role, [...STAFF_ROLES]), matchesSearch(query.q)),
    asc(user.createdAt),
    query,
    teamColumns,
  );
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
