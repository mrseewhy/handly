/**
 * Seeds two demo workspaces (Acme and Globex), each with an owner, an agent,
 * customers, tickets with threads, an activity log and notifications, plus a
 * suspended workspace (Initech).
 *
 * Run with: npm run db:seed
 *
 * Idempotent: existing rows with the same ids are replaced.
 */
import "dotenv/config";
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { sslFor } from "../lib/db/ssl.ts";

const DEMO_PASSWORD = "handly-demo-2026";

const ADMIN_ID = "usr_admin_maya";
const AGENT_ID = "usr_agent_sam";
const PLATFORM_ADMIN_ID = "usr_platform_pat";
const PLATFORM_MANAGER_ID = "usr_platform_morgan";
const CUSTOMER_ID = "usr_customer_alex";
const OTHER_CUSTOMER_ID = "usr_customer_dana";

/** Fixed "now" so seeded SLA states are stable and reproducible. */
const NOW = new Date("2026-10-05T12:00:00.000Z");
const hoursAgo = (h: number): Date => new Date(NOW.getTime() - h * 3_600_000);

const SLA_HOURS: Record<string, number> = { urgent: 4, high: 8, medium: 24, low: 72 };

function slaDeadline(createdAt: Date, priority: string): Date {
  const hours = SLA_HOURS[priority] ?? 24;
  return new Date(createdAt.getTime() + hours * 3_600_000);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: sslFor(process.env.DATABASE_URL),
});

/**
 * Tenants. Acme and Globex each have their own team, customers and tickets;
 * some Globex ticket numbers deliberately match Acme's (HND-1042 exists in
 * both), and alex@brightpath.io has a separate account in each, so isolation
 * is exercised where ids and emails collide. Initech shows the "workspace
 * suspended" page.
 */
const ACME = "org_acme";
const GLOBEX = "org_globex";

const organizations = [
  { id: ACME, slug: "acme", name: "Acme", status: "active", suspendedAt: null, suspendedReason: null },
  { id: GLOBEX, slug: "globex", name: "Globex", status: "active", suspendedAt: null, suspendedReason: null },
  {
    id: "org_initech",
    slug: "initech",
    name: "Initech",
    status: "suspended",
    suspendedAt: hoursAgo(48),
    suspendedReason: "Demo of a suspended workspace.",
  },
];

const users = [
  {
    id: ADMIN_ID,
    name: "Maya Lindqvist",
    email: "admin@handly.app",
    // The workspace owner. Signs in as "admin" in the e2e helpers.
    role: "owner",
  },
  {
    id: AGENT_ID,
    name: "Sam Okafor",
    email: "agent@handly.app",
    role: "agent",
  },
  {
    id: CUSTOMER_ID,
    name: "Alex Rivera",
    email: "alex@brightpath.io",
    role: "customer",
  },
  {
    id: OTHER_CUSTOMER_ID,
    name: "Dana Whitfield",
    email: "dana@northwind.co",
    role: "customer",
  },
];

const tickets = [
  {
    id: "HND-1044",
    number: 1044,
    subject: "Cannot sign in after password reset",
    description:
      "I reset my password twice and still get \"invalid credentials\" when signing in. This blocks my whole team from the dashboard.",
    status: "open",
    priority: "urgent",
    category: "account",
    creatorId: CUSTOMER_ID,
    creatorName: "Alex Rivera",
    creatorEmail: "alex@brightpath.io",
    assigneeId: ADMIN_ID,
    createdAt: hoursAgo(3),
    updatedAt: hoursAgo(1),
    firstResponseAt: null,
    resolvedAt: null,
    preview: "I reset my password twice and still get invalid credentials…",
    unreadForCustomer: false,
    unreadForAdmin: true,
  },
  {
    id: "HND-1042",
    number: 1042,
    subject: "Double charge on September invoice",
    description:
      "My card was charged twice for the same September invoice. I need the duplicate refunded.",
    status: "in_progress",
    priority: "high",
    category: "billing",
    creatorId: CUSTOMER_ID,
    creatorName: "Alex Rivera",
    creatorEmail: "alex@brightpath.io",
    assigneeId: ADMIN_ID,
    createdAt: hoursAgo(20),
    updatedAt: hoursAgo(5),
    firstResponseAt: hoursAgo(18),
    resolvedAt: null,
    preview: "Thanks for the invoice number — I can see the duplicate charge.",
    unreadForCustomer: true,
    unreadForAdmin: false,
  },
  {
    id: "HND-1039",
    number: 1039,
    subject: "API returns 500 on bulk export",
    description:
      "POST /api/export with more than 500 rows returns a 500. Smaller exports work fine.",
    status: "pending",
    priority: "urgent",
    category: "bug",
    creatorId: OTHER_CUSTOMER_ID,
    creatorName: "Dana Whitfield",
    creatorEmail: "dana@northwind.co",
    assigneeId: null,
    createdAt: hoursAgo(26),
    updatedAt: hoursAgo(22),
    firstResponseAt: null,
    resolvedAt: null,
    preview: "POST /api/export with more than 500 rows returns a 500…",
    unreadForCustomer: false,
    unreadForAdmin: true,
  },
  {
    id: "HND-1031",
    number: 1031,
    subject: "Change workspace email address",
    description: "We renamed the company and need the workspace email updated.",
    status: "resolved",
    priority: "low",
    category: "account",
    creatorId: OTHER_CUSTOMER_ID,
    creatorName: "Dana Whitfield",
    creatorEmail: "dana@northwind.co",
    assigneeId: ADMIN_ID,
    createdAt: hoursAgo(70),
    updatedAt: hoursAgo(60),
    firstResponseAt: hoursAgo(68),
    resolvedAt: hoursAgo(60),
    preview: "Your workspace email has been updated and confirmed.",
    unreadForCustomer: true,
    unreadForAdmin: false,
  },
  {
    id: "HND-1027",
    number: 1027,
    subject: "Feature request: saved views",
    description: "It would help if agents could save a filtered queue as a view.",
    status: "on_hold",
    priority: "medium",
    category: "feature_request",
    creatorId: CUSTOMER_ID,
    creatorName: "Alex Rivera",
    creatorEmail: "alex@brightpath.io",
    assigneeId: null,
    createdAt: hoursAgo(90),
    updatedAt: hoursAgo(80),
    firstResponseAt: hoursAgo(88),
    resolvedAt: null,
    preview: "Thanks — logged as a feature request for the team.",
    unreadForCustomer: false,
    unreadForAdmin: false,
  },
];

interface SeedReply {
  kind: "customer" | "agent" | "internal_note" | "system";
  authorId: string | null;
  authorName: string;
  authorRole: "user" | "owner" | "admin" | "agent" | "customer";
  body?: string;
  event?: string;
  at: Date;
}

/** Thread seeds keyed by display id. */
const threads: Record<string, SeedReply[]> = {
  "HND-1044": [
    {
      kind: "customer",
      authorId: CUSTOMER_ID,
      authorName: "Alex Rivera",
      authorRole: "customer",
      body: "I reset my password twice and still get \"invalid credentials\" when signing in. This blocks my whole team from the dashboard.",
      at: hoursAgo(3),
    },
    {
      kind: "system",
      authorId: null,
      authorName: "System",
      authorRole: "user",
      event: "Priority changed to Urgent",
      at: hoursAgo(2),
    },
  ],
  "HND-1042": [
    {
      kind: "customer",
      authorId: CUSTOMER_ID,
      authorName: "Alex Rivera",
      authorRole: "customer",
      body: "My card was charged twice for the same September invoice. I need the duplicate refunded.",
      at: hoursAgo(20),
    },
    {
      kind: "agent",
      authorId: ADMIN_ID,
      authorName: "Maya Lindqvist",
      authorRole: "admin",
      body: "Thanks for the invoice number — I can see the duplicate charge and have queued a refund. It should land in 3–5 business days.",
      at: hoursAgo(18),
    },
    {
      kind: "internal_note",
      authorId: ADMIN_ID,
      authorName: "Maya Lindqvist",
      authorRole: "admin",
      body: "Stripe shows two settled payments for inv_9f21. Refund issued via the billing dashboard.",
      at: hoursAgo(17),
    },
    {
      kind: "system",
      authorId: null,
      authorName: "System",
      authorRole: "user",
      event: "Status changed to In progress",
      at: hoursAgo(5),
    },
  ],
  "HND-1039": [
    {
      kind: "customer",
      authorId: OTHER_CUSTOMER_ID,
      authorName: "Dana Whitfield",
      authorRole: "customer",
      body: "POST /api/export with more than 500 rows returns a 500. Smaller exports work fine.",
      at: hoursAgo(26),
    },
    {
      kind: "system",
      authorId: null,
      authorName: "System",
      authorRole: "user",
      event: "Status changed to Pending",
      at: hoursAgo(22),
    },
  ],
  "HND-1031": [
    {
      kind: "customer",
      authorId: OTHER_CUSTOMER_ID,
      authorName: "Dana Whitfield",
      authorRole: "customer",
      body: "We renamed the company and need the workspace email updated.",
      at: hoursAgo(70),
    },
    {
      kind: "agent",
      authorId: ADMIN_ID,
      authorName: "Maya Lindqvist",
      authorRole: "admin",
      body: "Your workspace email has been updated and confirmed.",
      at: hoursAgo(60),
    },
  ],
  "HND-1027": [
    {
      kind: "customer",
      authorId: CUSTOMER_ID,
      authorName: "Alex Rivera",
      authorRole: "customer",
      body: "It would help if agents could save a filtered queue as a view.",
      at: hoursAgo(90),
    },
    {
      kind: "agent",
      authorId: ADMIN_ID,
      authorName: "Maya Lindqvist",
      authorRole: "admin",
      body: "Thanks — logged as a feature request for the team.",
      at: hoursAgo(88),
    },
  ],
};

const activity = [
  { kind: "ticket_created", actor: "Alex Rivera", actorId: CUSTOMER_ID, action: "created ticket", target: "HND-1044 · Cannot sign in after password reset", href: "/admin/tickets/HND-1044", at: hoursAgo(3) },
  { kind: "ticket_created", actor: "Alex Rivera", actorId: CUSTOMER_ID, action: "created ticket", target: "HND-1042 · Double charge on September invoice", href: "/admin/tickets/HND-1042", at: hoursAgo(20) },
  { kind: "reply", actor: "Maya Lindqvist", actorId: ADMIN_ID, action: "replied to", target: "HND-1042 · Double charge on September invoice", href: "/admin/tickets/HND-1042", at: hoursAgo(18) },
  { kind: "status_change", actor: "Maya Lindqvist", actorId: ADMIN_ID, action: "moved to In progress", target: "HND-1042 · Double charge on September invoice", href: "/admin/tickets/HND-1042", at: hoursAgo(5) },
  { kind: "ticket_created", actor: "Dana Whitfield", actorId: OTHER_CUSTOMER_ID, action: "created ticket", target: "HND-1039 · API returns 500 on bulk export", href: "/admin/tickets/HND-1039", at: hoursAgo(26) },
  { kind: "status_change", actor: "Maya Lindqvist", actorId: ADMIN_ID, action: "resolved", target: "HND-1031 · Change workspace email address", href: "/admin/tickets/HND-1031", at: hoursAgo(60) },
  { kind: "auth", actor: "Maya Lindqvist", actorId: ADMIN_ID, action: "signed in", target: "web app", href: null, at: hoursAgo(12) },
];

/* ------------------------------------------------------------------ */
/* Globex: a second workspace with its own people and tickets          */
/* ------------------------------------------------------------------ */

const GLOBEX_OWNER_ID = "usr_globex_owner_grace";
const GLOBEX_AGENT_ID = "usr_globex_agent_leo";
const GLOBEX_ALEX_ID = "usr_globex_customer_alex";
const GLOBEX_PRIYA_ID = "usr_globex_customer_priya";

const globexUsers: SeedUser[] = [
  { id: GLOBEX_OWNER_ID, name: "Grace Obi", email: "grace@globex.test", role: "owner" },
  { id: GLOBEX_AGENT_ID, name: "Leo Park", email: "leo@globex.test", role: "agent" },
  // Same email as Acme's Alex, but a separate account in this workspace.
  { id: GLOBEX_ALEX_ID, name: "Alex Rivera (Globex)", email: "alex@brightpath.io", role: "customer" },
  { id: GLOBEX_PRIYA_ID, name: "Priya Nair", email: "priya@example.com", role: "customer" },
];

const globexTickets: SeedTicket[] = [
  {
    // Same display id as an Acme ticket on purpose.
    id: "HND-1042",
    number: 1042,
    subject: "Globex: shipment tracking page shows the wrong warehouse",
    description:
      "Our tracking page lists every parcel as leaving the Leeds warehouse, but they ship from Rotterdam.",
    status: "open",
    priority: "medium",
    category: "bug",
    creatorId: GLOBEX_PRIYA_ID,
    creatorName: "Priya Nair",
    creatorEmail: "priya@example.com",
    assigneeId: GLOBEX_AGENT_ID,
    createdAt: hoursAgo(6),
    updatedAt: hoursAgo(6),
    firstResponseAt: null,
    resolvedAt: null,
    preview: "Our tracking page lists every parcel as leaving the Leeds warehouse…",
    unreadForCustomer: false,
    unreadForAdmin: true,
  },
  {
    id: "HND-2",
    number: 2,
    subject: "Globex: password reset email never arrives",
    description:
      "I requested a password reset three times and no email arrived, not even in spam. I am locked out.",
    status: "resolved",
    priority: "high",
    category: "account",
    creatorId: GLOBEX_ALEX_ID,
    creatorName: "Alex Rivera (Globex)",
    creatorEmail: "alex@brightpath.io",
    assigneeId: GLOBEX_OWNER_ID,
    createdAt: hoursAgo(90),
    updatedAt: hoursAgo(70),
    firstResponseAt: hoursAgo(85),
    resolvedAt: hoursAgo(70),
    preview: "Our mail provider was blocking the reset domain; it is fixed now.",
    unreadForCustomer: false,
    unreadForAdmin: false,
  },
  {
    id: "HND-1",
    number: 1,
    subject: "Globex: export orders to CSV",
    description: "Is there a way to export all of last month's orders to a CSV file for accounting?",
    status: "pending",
    priority: "low",
    category: "feature_request",
    creatorId: GLOBEX_PRIYA_ID,
    creatorName: "Priya Nair",
    creatorEmail: "priya@example.com",
    assigneeId: null,
    createdAt: hoursAgo(120),
    updatedAt: hoursAgo(100),
    firstResponseAt: hoursAgo(100),
    resolvedAt: null,
    preview: "Not yet, but it is on the roadmap. We will update this ticket.",
    unreadForCustomer: true,
    unreadForAdmin: false,
  },
];

const globexThreads: Record<string, SeedReply[]> = {
  "HND-1042": [
    {
      kind: "customer",
      authorId: GLOBEX_PRIYA_ID,
      authorName: "Priya Nair",
      authorRole: "customer",
      body: "Our tracking page lists every parcel as leaving the Leeds warehouse, but they ship from Rotterdam.",
      at: hoursAgo(6),
    },
  ],
  "HND-2": [
    {
      kind: "customer",
      authorId: GLOBEX_ALEX_ID,
      authorName: "Alex Rivera (Globex)",
      authorRole: "customer",
      body: "I requested a password reset three times and no email arrived, not even in spam. I am locked out.",
      at: hoursAgo(90),
    },
    {
      kind: "agent",
      authorId: GLOBEX_OWNER_ID,
      authorName: "Grace Obi",
      authorRole: "owner",
      body: "Our mail provider was blocking the reset domain; it is fixed now. Please request a new reset link and it will arrive within a minute.",
      at: hoursAgo(85),
    },
    {
      kind: "internal_note",
      authorId: GLOBEX_OWNER_ID,
      authorName: "Grace Obi",
      authorRole: "owner",
      body: "GLOBEX-INTERNAL: allow-listed the reset domain with the mail provider.",
      at: hoursAgo(84),
    },
  ],
  "HND-1": [
    {
      kind: "customer",
      authorId: GLOBEX_PRIYA_ID,
      authorName: "Priya Nair",
      authorRole: "customer",
      body: "Is there a way to export all of last month's orders to a CSV file for accounting?",
      at: hoursAgo(120),
    },
    {
      kind: "agent",
      authorId: GLOBEX_AGENT_ID,
      authorName: "Leo Park",
      authorRole: "agent",
      body: "Not yet, but it is on the roadmap. We will update this ticket.",
      at: hoursAgo(100),
    },
  ],
};

const globexActivity: SeedActivity[] = [
  { kind: "ticket_created", actor: "Priya Nair", actorId: GLOBEX_PRIYA_ID, action: "created ticket", target: "HND-1042 · Globex: shipment tracking page shows the wrong warehouse", href: "/admin/tickets/HND-1042", at: hoursAgo(6) },
  { kind: "reply", actor: "Grace Obi", actorId: GLOBEX_OWNER_ID, action: "replied to", target: "HND-2 · Globex: password reset email never arrives", href: "/admin/tickets/HND-2", at: hoursAgo(85) },
];

const globexNotifications: SeedNotification[] = [
  { userId: GLOBEX_AGENT_ID, title: "You were assigned HND-1042", body: "Grace Obi assigned this ticket to you.", href: "/admin/tickets/HND-1042", tone: "info", read: false, at: hoursAgo(6) },
  { userId: GLOBEX_PRIYA_ID, title: "New reply on HND-1", body: "Leo Park replied to your ticket.", href: "/dashboard/tickets/HND-1", tone: "info", read: false, at: hoursAgo(100) },
];

const acmeNotifications: SeedNotification[] = [
  { userId: CUSTOMER_ID, title: "New reply on HND-1042", body: "Maya Lindqvist replied to your billing question.", href: "/dashboard/tickets/HND-1042", tone: "info", read: false, at: hoursAgo(18) },
  { userId: CUSTOMER_ID, title: "HND-1031 was resolved", body: "Your workspace email change is complete.", href: "/dashboard/tickets/HND-1031", tone: "success", read: true, at: hoursAgo(60) },
  { userId: CUSTOMER_ID, title: "SLA at risk on HND-1044", body: "An urgent ticket is close to breaching its SLA.", href: "/dashboard/tickets/HND-1044", tone: "warning", read: false, at: hoursAgo(1) },
  { userId: ADMIN_ID, title: "1 ticket needs a first reply", body: "The unanswered queue has an urgent ticket.", href: "/admin/tickets/unanswered", tone: "danger", read: false, at: hoursAgo(1) },
  { userId: ADMIN_ID, title: "Daily summary ready", body: "5 tickets created, 2 resolved in the last 24 hours.", href: "/admin", tone: "info", read: true, at: hoursAgo(12) },
];

type SeedUser = { id: string; name: string; email: string; role: string };
type SeedTicket = (typeof tickets)[number];
type SeedActivity = (typeof activity)[number];
type SeedNotification = {
  userId: string;
  title: string;
  body: string;
  href: string;
  tone: string;
  read: boolean;
  at: Date;
};

/** Inserts one workspace's users, tickets, threads, activity and notifications. */
async function insertWorkspace(
  client: import("pg").PoolClient,
  orgId: string,
  passwordHash: string,
  data: {
    users: SeedUser[];
    tickets: SeedTicket[];
    threads: Record<string, SeedReply[]>;
    activity: SeedActivity[];
    notifications: SeedNotification[];
  },
) {
  for (const u of data.users) {
    await client.query(
      `INSERT INTO auth."user" (id, organization_id, name, email, email_verified, role, created_at, updated_at)
       VALUES ($1,$2,$3,$4,true,$5,$6,$6)`,
      [u.id, orgId, u.name, u.email, u.role, hoursAgo(2000)],
    );
    await client.query(
      `INSERT INTO auth.account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       VALUES ($1,$2,'credential',$3,$4,$5,$5)`,
      [randomUUID(), u.id, u.id, passwordHash, hoursAgo(2000)],
    );
  }

  for (const t of data.tickets) {
    await client.query(
      `INSERT INTO tickets
        (organization_id, id, number, subject, description, status, priority, category,
         creator_id, creator_name, creator_email, assignee_id,
         created_at, updated_at, first_response_at, resolved_at, sla_deadline,
         preview, unread_for_customer, unread_for_admin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [
        orgId, t.id, t.number, t.subject, t.description, t.status, t.priority, t.category,
        t.creatorId, t.creatorName, t.creatorEmail, t.assigneeId,
        t.createdAt, t.updatedAt, t.firstResponseAt, t.resolvedAt,
        slaDeadline(t.createdAt, t.priority),
        t.preview, t.unreadForCustomer, t.unreadForAdmin,
      ],
    );
  }

  for (const [ticketId, replies] of Object.entries(data.threads)) {
    for (const r of replies) {
      await client.query(
        `INSERT INTO ticket_replies
          (id, organization_id, ticket_id, author_id, author_name, author_role, kind, body, event, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [randomUUID(), orgId, ticketId, r.authorId, r.authorName, r.authorRole, r.kind, r.body ?? null, r.event ?? null, r.at],
      );
    }
  }

  for (const a of data.activity) {
    await client.query(
      `INSERT INTO activity_log (id, organization_id, actor_id, actor_name, kind, action, target, href, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [randomUUID(), orgId, a.actorId, a.actor, a.kind, a.action, a.target, a.href, a.at],
    );
  }

  for (const n of data.notifications) {
    await client.query(
      `INSERT INTO notifications (id, organization_id, user_id, title, body, href, tone, read, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [randomUUID(), orgId, n.userId, n.title, n.body, n.href, n.tone, n.read, n.at],
    );
  }
}

async function main() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Clean slate for the demo rows (not the schema).
    await client.query("DELETE FROM notifications");
    await client.query("DELETE FROM activity_log");
    await client.query("DELETE FROM ticket_replies");
    await client.query("DELETE FROM tickets");
    await client.query('DELETE FROM auth.session');
    await client.query('DELETE FROM auth.account');
    await client.query("DELETE FROM ai_suggestions");
    await client.query("DELETE FROM attachments");
    await client.query("DELETE FROM invitations");
    await client.query('DELETE FROM auth."user"');
    await client.query("DELETE FROM organizations");
    await client.query("DELETE FROM platform_audit_log");

    // Each workspace's counter starts after its highest seeded ticket number.
    const nextNumber = (rows: { number: number }[]) =>
      rows.length ? Math.max(...rows.map((t) => t.number)) + 1 : 1;
    const counters: Record<string, number> = {
      [ACME]: nextNumber(tickets),
      [GLOBEX]: nextNumber(globexTickets),
    };
    for (const o of organizations) {
      await client.query(
        `INSERT INTO organizations
           (id, slug, name, status, suspended_at, suspended_reason, next_ticket_number, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
        [
          o.id, o.slug, o.name, o.status, o.suspendedAt, o.suspendedReason,
          counters[o.id] ?? 1,
          hoursAgo(2000),
        ],
      );
    }

    const passwordHash = await hashPassword(DEMO_PASSWORD);

    await insertWorkspace(client, ACME, passwordHash, {
      users,
      tickets,
      threads,
      activity,
      notifications: acmeNotifications,
    });
    // Platform staff for the console at /admin/platform (no workspace): an
    // admin, who also manages staff, and a manager.
    for (const staff of [
      { id: PLATFORM_ADMIN_ID, name: "Pat Platform", email: "platform@handly.app", role: "platform_admin" },
      { id: PLATFORM_MANAGER_ID, name: "Morgan Manager", email: "manager@handly.app", role: "platform_manager" },
    ]) {
      await client.query(
        `INSERT INTO auth."user" (id, organization_id, name, email, email_verified, role, created_at, updated_at)
         VALUES ($1, NULL, $2, $3, true, $4, $5, $5)`,
        [staff.id, staff.name, staff.email, staff.role, hoursAgo(2000)],
      );
      await client.query(
        `INSERT INTO auth.account (id, account_id, provider_id, user_id, password, created_at, updated_at)
         VALUES ($1,$2,'credential',$2,$3,$4,$4)`,
        [randomUUID(), staff.id, passwordHash, hoursAgo(2000)],
      );
    }

    await insertWorkspace(client, GLOBEX, passwordHash, {
      users: globexUsers,
      tickets: globexTickets,
      threads: globexThreads,
      activity: globexActivity,
      notifications: globexNotifications,
    });

    await client.query("COMMIT");
    console.log("Seed complete.");
    console.log(`  organizations: ${organizations.map((o) => o.slug).join(", ")}`);
    console.log(`  users: ${users.length} acme, ${globexUsers.length} globex`);
    console.log(`  tickets: ${tickets.length} acme, ${globexTickets.length} globex`);
    console.log(
      `  replies: ${Object.values(threads).reduce((n, t) => n + t.length, 0)}`,
    );
    console.log(`  activity: ${activity.length}`);
    console.log(`\nDemo sign-in (password for everyone: ${DEMO_PASSWORD})`);
    console.log("  http://acme.localhost:3000/sign-in");
    console.log("    owner    admin@handly.app");
    console.log("    agent    agent@handly.app");
    console.log("    customer alex@brightpath.io, dana@northwind.co");
    console.log("  http://globex.localhost:3000/sign-in");
    console.log("    owner    grace@globex.test");
    console.log("    agent    leo@globex.test");
    console.log("    customer alex@brightpath.io (a separate account), priya@example.com");
    console.log("  http://localhost:3000/admin/platform (platform console)");
    console.log("    admin    platform@handly.app");
    console.log("    manager  manager@handly.app");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
