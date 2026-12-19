import "server-only";

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getPlatformAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { contactMessages, organizations, platformAuditLog, tickets, user } from "@/lib/db/schema";
import { UnauthorizedError } from "@/lib/data/dal/session";
import { getAiUsageToday } from "@/lib/ai/usage";
import { makePage, parsePage, type Page } from "@/lib/pagination";
import { PLATFORM_HOME, PLATFORM_SIGN_IN } from "@/lib/platform-paths";
import { canManagePlatformStaff, isPlatformRole, PLATFORM_ADMIN_ROLE, type PlatformRole } from "@/lib/roles";
import { getRootDomain, parseHost } from "@/lib/tenant-host";

/**
 * The super-admin console's data layer (docs/multi-tenancy.md §10).
 *
 * Platform staff are accounts with no workspace (organization_id null) and a
 * platform role (admin or manager, lib/roles.ts), signed in on the root
 * domain only. They manage
 * organisations, but this layer deliberately offers no way to read a
 * workspace's tickets or threads: support access to tenant data, if ever
 * needed, should be explicit, time-limited and audited (§15).
 */

export interface PlatformActor {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
}

/** The signed-in platform staff member, or null (wrong host, no session, or not platform staff). */
export const getPlatformActor = cache(async (): Promise<PlatformActor | null> => {
  const requestHeaders = await headers();
  if (parseHost(requestHeaders.get("host"), getRootDomain()).kind !== "root") return null;

  const session = await getPlatformAuth().api.getSession({ headers: requestHeaders });
  if (!session?.user) return null;

  const u = session.user as typeof session.user & {
    organizationId?: string | null;
    role?: string | null;
  };
  // The platform instance only sees accounts with no workspace; the role is
  // checked as well so a stray no-workspace account is never treated as staff.
  if (u.organizationId != null || !isPlatformRole(u.role)) return null;

  // Read the role and suspension fresh: a change made by an admin applies at
  // once, not when the session cookie's cached copy expires.
  const [row] = await db
    .select({ suspendedAt: user.suspendedAt, role: user.role })
    .from(user)
    .where(and(isNull(user.organizationId), eq(user.id, u.id)))
    .limit(1);
  if (!row || row.suspendedAt || !isPlatformRole(row.role)) return null;

  return { id: u.id, name: u.name, email: u.email, role: row.role };
});

/** Throws unless platform staff (admin or manager) are signed in. For server actions. */
export async function requirePlatformStaff(): Promise<PlatformActor> {
  const actor = await getPlatformActor();
  if (!actor) throw new UnauthorizedError();
  return actor;
}

/** Throws unless a platform admin is signed in: staff management. For server actions. */
export async function requirePlatformAdmin(): Promise<PlatformActor> {
  const actor = await requirePlatformStaff();
  if (!canManagePlatformStaff(actor.role)) throw new UnauthorizedError();
  return actor;
}

/** Page guard: sends anyone who isn't platform staff to the console's sign-in page. */
export async function requirePlatformStaffPage(next = PLATFORM_HOME): Promise<PlatformActor> {
  const actor = await getPlatformActor();
  if (!actor) redirect(`${PLATFORM_SIGN_IN}?next=${encodeURIComponent(next)}`);
  return actor;
}

/** Page guard for admin-only pages: managers go back to the overview. */
export async function requirePlatformAdminPage(next = PLATFORM_HOME): Promise<PlatformActor> {
  const actor = await requirePlatformStaffPage(next);
  if (!canManagePlatformStaff(actor.role)) redirect(PLATFORM_HOME);
  return actor;
}

/* ------------------------------------------------------------------ */
/* Organisations                                                       */
/* ------------------------------------------------------------------ */

export interface OrganizationSummary {
  id: string;
  slug: string;
  name: string;
  status: "active" | "suspended";
  createdAt: string;
  ownerEmail: string | null;
  users: number;
  tickets: number;
  customDomain: string | null;
  customDomainStatus: "pending" | "active" | null;
}

// Subqueries written out in full: Drizzle may print a selected column
// unqualified, which inside a subquery would point at the wrong table.
const summaryColumns = {
  id: organizations.id,
  slug: organizations.slug,
  name: organizations.name,
  status: organizations.status,
  createdAt: organizations.createdAt,
  ownerEmail: sql<string | null>`(select u.email from auth."user" u
    where u.organization_id = "organizations"."id" and u.role = 'owner' limit 1)`,
  users: sql<number>`(select count(*)::int from auth."user" u
    where u.organization_id = "organizations"."id")`,
  tickets: sql<number>`(select count(*)::int from tickets t
    where t.organization_id = "organizations"."id")`,
  customDomain: sql<string | null>`(select d.hostname from domains d
    where d.organization_id = "organizations"."id")`,
  customDomainStatus: sql<"pending" | "active" | null>`(select d.status::text from domains d
    where d.organization_id = "organizations"."id")`,
};

function toSummary(row: {
  id: string;
  slug: string;
  name: string;
  status: "active" | "suspended";
  createdAt: Date;
  ownerEmail: string | null;
  users: number;
  tickets: number;
  customDomain: string | null;
  customDomainStatus: "pending" | "active" | null;
}): OrganizationSummary {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

/** Every organisation, newest first. */
export async function listOrganizations(): Promise<OrganizationSummary[]> {
  await requirePlatformStaff();
  const rows = await db.select(summaryColumns).from(organizations).orderBy(desc(organizations.createdAt));
  return rows.map(toSummary);
}

export interface OrganizationDetail extends OrganizationSummary {
  suspendedAt: string | null;
  suspendedReason: string | null;
  staff: number;
  openTickets: number;
  aiCallsToday: number;
  aiLimit: number;
  history: AuditEntry[];
}

/** One organisation, with counts and its audit history. No ticket content. */
export async function getOrganization(id: string): Promise<OrganizationDetail | null> {
  await requirePlatformStaff();
  const [row] = await db
    .select({
      ...summaryColumns,
      suspendedAt: organizations.suspendedAt,
      suspendedReason: organizations.suspendedReason,
      staff: sql<number>`(select count(*)::int from auth."user" u
        where u.organization_id = "organizations"."id" and u.role in ('owner', 'admin', 'agent'))`,
      openTickets: sql<number>`(select count(*)::int from tickets t
        where t.organization_id = "organizations"."id"
          and t.status in ('open', 'in_progress', 'pending', 'on_hold'))`,
    })
    .from(organizations)
    .where(eq(organizations.id, id))
    .limit(1);
  if (!row) return null;

  const [usage, history] = await Promise.all([
    getAiUsageToday(db, id),
    db
      .select(auditColumns)
      .from(platformAuditLog)
      .leftJoin(user, eq(user.id, platformAuditLog.actorId))
      .where(eq(platformAuditLog.organizationId, id))
      .orderBy(desc(platformAuditLog.createdAt))
      .limit(20),
  ]);

  return {
    ...toSummary(row),
    suspendedAt: row.suspendedAt?.toISOString() ?? null,
    suspendedReason: row.suspendedReason,
    staff: row.staff,
    openTickets: row.openTickets,
    aiCallsToday: usage.calls,
    aiLimit: usage.limit,
    history: history.map(toAudit),
  };
}

/* ------------------------------------------------------------------ */
/* Audit log                                                           */
/* ------------------------------------------------------------------ */

export type AuditAction = (typeof platformAuditLog.action.enumValues)[number];

export interface AuditEntry {
  id: string;
  action: AuditAction;
  /** Null for staff events. */
  organizationId: string | null;
  organizationSlug: string | null;
  actorName: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

const auditColumns = {
  id: platformAuditLog.id,
  action: platformAuditLog.action,
  organizationId: platformAuditLog.organizationId,
  organizationSlug: platformAuditLog.organizationSlug,
  actorName: user.name,
  detail: platformAuditLog.detail,
  createdAt: platformAuditLog.createdAt,
};

function toAudit(row: {
  id: string;
  action: AuditEntry["action"];
  organizationId: string | null;
  organizationSlug: string | null;
  actorName: string | null;
  detail: unknown;
  createdAt: Date;
}): AuditEntry {
  return {
    ...row,
    detail: (row.detail as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Platform activity: everything platform staff and organisation sign-ups did,
 * newest first. Admins only; `personId` narrows it to one person.
 */
export async function listPlatformActivity(
  pageParam?: string | string[],
  personId?: string,
): Promise<Page<AuditEntry>> {
  await requirePlatformAdmin();
  return pageOfActivity(pageParam, personId);
}

/** My activity: what the signed-in staff member did in the console. Nobody else's. */
export async function listMyPlatformActivity(pageParam?: string | string[]): Promise<Page<AuditEntry>> {
  const actor = await requirePlatformStaff();
  return pageOfActivity(pageParam, actor.id);
}

async function pageOfActivity(pageParam: string | string[] | undefined, actorId?: string): Promise<Page<AuditEntry>> {
  const params = parsePage(pageParam, 50);
  const where = actorId ? eq(platformAuditLog.actorId, actorId) : undefined;
  const [rows, [countRow]] = await Promise.all([
    db
      .select(auditColumns)
      .from(platformAuditLog)
      .leftJoin(user, eq(user.id, platformAuditLog.actorId))
      .where(where)
      .orderBy(desc(platformAuditLog.createdAt))
      .limit(params.pageSize)
      .offset(params.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(platformAuditLog).where(where),
  ]);
  return makePage(rows.map(toAudit), countRow?.n ?? 0, params);
}

/**
 * People who appear in platform activity, for its person filter: platform
 * staff, and organisation owners (who appear as the creators of their
 * organisation). Admins only.
 */
export async function listPlatformActivityPeople(): Promise<Array<{ id: string; name: string; staff: boolean }>> {
  await requirePlatformAdmin();
  const rows = await db
    .select({ id: user.id, name: user.name, organizationId: user.organizationId })
    .from(user)
    .where(sql`exists (select 1 from platform_audit_log l where l.actor_id = "user"."id")`)
    .orderBy(asc(user.name));
  return rows.map((r) => ({ id: r.id, name: r.name, staff: r.organizationId === null }));
}

/* ------------------------------------------------------------------ */
/* Contact messages (from the marketing site)                          */
/* ------------------------------------------------------------------ */

export interface ContactMessageView {
  id: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  handledAt: string | null;
  createdAt: string;
}

/** Contact-form messages to Handly, unhandled first, then oldest first. */
export async function listContactMessages(): Promise<ContactMessageView[]> {
  await requirePlatformStaff();
  const rows = await db
    .select()
    .from(contactMessages)
    .orderBy(sql`${contactMessages.handledAt} asc nulls first`, asc(contactMessages.createdAt));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    topic: row.topic,
    message: row.message,
    handledAt: row.handledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** For the console navigation badge. */
export async function countUnhandledMessages(): Promise<number> {
  await requirePlatformStaff();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(contactMessages)
    .where(isNull(contactMessages.handledAt));
  return row?.n ?? 0;
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

export interface PlatformOverview {
  organizations: { total: number; active: number; suspended: number; newThisWeek: number };
  people: number;
  tickets: { total: number; open: number };
  unhandledMessages: number;
  staff: { admins: number; managers: number };
  newest: OrganizationSummary[];
  /** The whole platform's for admins; the manager's own for managers. */
  recent: AuditEntry[];
  recentScope: "platform" | "mine";
}

/** The console's landing page: counts across the platform, newest sign-ups, latest events. */
export async function getPlatformOverview(): Promise<PlatformOverview> {
  const actor = await requirePlatformStaff();
  // Managers see only their own activity, never the platform-wide log.
  const recentScope = canManagePlatformStaff(actor.role) ? "platform" : "mine";
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60_000);

  const [[orgs], [people], [ticketCounts], [messages], [staffCounts], newest, recent] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        active: sql<number>`count(*) filter (where ${organizations.status} = 'active')::int`,
        suspended: sql<number>`count(*) filter (where ${organizations.status} = 'suspended')::int`,
        newThisWeek: sql<number>`count(*) filter (where ${organizations.createdAt} >= ${weekAgo})::int`,
      })
      .from(organizations),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(user)
      .where(sql`${user.organizationId} is not null`),
    db
      .select({
        total: sql<number>`count(*)::int`,
        open: sql<number>`count(*) filter (where ${tickets.status} in ('open', 'in_progress', 'pending', 'on_hold'))::int`,
      })
      .from(tickets),
    db.select({ n: sql<number>`count(*)::int` }).from(contactMessages).where(isNull(contactMessages.handledAt)),
    db
      .select({
        admins: sql<number>`count(*) filter (where ${user.role} = 'platform_admin')::int`,
        managers: sql<number>`count(*) filter (where ${user.role} = 'platform_manager')::int`,
      })
      .from(user)
      .where(and(isNull(user.organizationId), isNull(user.suspendedAt))),
    db.select(summaryColumns).from(organizations).orderBy(desc(organizations.createdAt)).limit(5),
    db
      .select(auditColumns)
      .from(platformAuditLog)
      .leftJoin(user, eq(user.id, platformAuditLog.actorId))
      .where(recentScope === "mine" ? eq(platformAuditLog.actorId, actor.id) : undefined)
      .orderBy(desc(platformAuditLog.createdAt))
      .limit(6),
  ]);

  return {
    organizations: {
      total: orgs?.total ?? 0,
      active: orgs?.active ?? 0,
      suspended: orgs?.suspended ?? 0,
      newThisWeek: orgs?.newThisWeek ?? 0,
    },
    people: people?.n ?? 0,
    tickets: { total: ticketCounts?.total ?? 0, open: ticketCounts?.open ?? 0 },
    unhandledMessages: messages?.n ?? 0,
    staff: { admins: staffCounts?.admins ?? 0, managers: staffCounts?.managers ?? 0 },
    newest: newest.map(toSummary),
    recent: recent.map(toAudit),
    recentScope,
  };
}

/* ------------------------------------------------------------------ */
/* Platform staff (admins only)                                        */
/* ------------------------------------------------------------------ */

export interface PlatformStaffMember {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  /** False until they open their invitation and choose a password. */
  hasPassword: boolean;
  suspended: boolean;
  createdAt: string;
  isYou: boolean;
}

/** Every platform staff account, admins first, then by name. */
export async function listPlatformStaff(): Promise<PlatformStaffMember[]> {
  const actor = await requirePlatformAdmin();
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      suspendedAt: user.suspendedAt,
      createdAt: user.createdAt,
      // Written out in full: see the note on summaryColumns.
      hasPassword: sql<boolean>`exists (select 1 from auth.account a
        where a.user_id = "user"."id" and a.provider_id = 'credential' and a.password is not null)`,
    })
    .from(user)
    .where(isNull(user.organizationId))
    .orderBy(sql`${user.role} = ${PLATFORM_ADMIN_ROLE} desc`, asc(user.name));

  return rows
    .filter((row): row is typeof row & { role: PlatformRole } => isPlatformRole(row.role))
    .map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      hasPassword: row.hasPassword,
      suspended: row.suspendedAt !== null,
      createdAt: row.createdAt.toISOString(),
      isYou: row.id === actor.id,
    }));
}
