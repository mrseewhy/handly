import { relations, sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Raw binary column. Attachments live in Postgres (bytea) rather than an
 * external bucket: the database is already provisioned, it survives serverless
 * deploys, and it keeps downloads behind the same authorization as the ticket.
 */
const bytea = customType<{ data: Buffer; notNull: false; default: false }>({
  dataType() {
    return "bytea";
  },
});

/*
 * Multi-tenancy (docs/multi-tenancy.md §7)
 * ----------------------------------------
 * Every tenant table carries `organization_id`, and every reference between
 * tenant rows is a composite foreign key on (organization_id, <id>). The
 * database itself therefore refuses an Acme ticket assigned to a Globex agent,
 * or a reply filed under another workspace's ticket, whatever the app does.
 *
 * Nullable user references (creator, assignee, author, …) must clear only the
 * user column when the account is deleted, never `organization_id`. Postgres
 * 15+ writes that as `ON DELETE SET NULL (column)`, which Drizzle cannot
 * express: those constraints are declared below as plain "set null" and the
 * column list is added by hand in the baseline migration
 * (drizzle/0000_baseline.sql). Keep the two in step.
 */

/* ------------------------------------------------------------------ */
/* Organisations (tenants)                                             */
/* ------------------------------------------------------------------ */

export const organizationStatusEnum = pgEnum("organization_status", [
  "active",
  "suspended",
]);

/**
 * One row per tenant. `slug` is the subdomain (acme → acme.handly.com) and is
 * fixed after creation; validation lives in lib/tenant-host.ts.
 */
export const organizations = pgTable("organizations", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  status: organizationStatusEnum("status").notNull().default("active"),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  suspendedReason: text("suspended_reason"),
  /**
   * The next HND-<n> for this workspace. Ticket creation takes it with
   * `UPDATE … SET next_ticket_number = next_ticket_number + 1 RETURNING`,
   * whose row lock serialises numbering per workspace without blocking others.
   */
  nextTicketNumber: integer("next_ticket_number").notNull().default(1),
  /** The workspace's own AI switch (/admin/ai). Off: no ticket text goes to the model. */
  aiEnabled: boolean("ai_enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type OrganizationRow = typeof organizations.$inferSelect;

/* ------------------------------------------------------------------ */
/* Better Auth tables (schema: auth)                                   */
/* ------------------------------------------------------------------ */

/**
 * Better Auth owns these tables. Column names/keys match what
 * `getAuthTables()` expects, so the drizzle adapter needs no overrides.
 * `role`, `organization_id` and the suspension fields are ours.
 */
export const authSchema = pgSchema("auth");

export const user = authSchema.table(
  "user",
  {
    id: text("id").primaryKey(),
    /**
     * The workspace this account belongs to. Null only for platform staff
     * (the super-admin console, step 7), who belong to no workspace.
     */
    organizationId: text("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    /** Stored lowercase; unique per workspace, not globally. */
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    role: text("role"),
    /**
     * Set when a workspace admin suspends the account. A suspended account
     * cannot start a session (lib/auth databaseHooks), and suspending it
     * deletes its sessions.
     */
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspendedReason: text("suspended_reason"),
  },
  (t) => [
    // The same person may hold separate accounts in two workspaces. NULLS NOT
    // DISTINCT keeps platform staff (organization_id null) unique too.
    unique("user_org_email_unique").on(t.organizationId, t.email).nullsNotDistinct(),
    // Target of every composite (organization_id, user id) foreign key.
    unique("user_org_id_unique").on(t.organizationId, t.id),
  ],
);

export const session = authSchema.table(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = authSchema.table(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = authSchema.table(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/* ------------------------------------------------------------------ */
/* Application enums — must stay in sync with lib/ticket-config.ts     */
/* ------------------------------------------------------------------ */

export const ticketStatusEnum = pgEnum("ticket_status", [
  "open",
  "in_progress",
  "pending",
  "on_hold",
  "resolved",
  "closed",
]);

export const ticketPriorityEnum = pgEnum("ticket_priority", [
  "urgent",
  "high",
  "medium",
  "low",
]);

export const ticketCategoryEnum = pgEnum("ticket_category", [
  "billing",
  "technical",
  "account",
  "bug",
  "feature_request",
  "other",
]);

export const ticketReplyKindEnum = pgEnum("ticket_reply_kind", [
  "customer",
  "agent",
  "internal_note",
  "system",
]);

export const activityKindEnum = pgEnum("activity_kind", [
  "ticket_created",
  "reply",
  "status_change",
  "assignment",
  "admin",
  "auth",
  "user_admin",
]);

export const notificationToneEnum = pgEnum("notification_tone", [
  "info",
  "success",
  "warning",
  "danger",
]);

/** organization_id column shared by every tenant table. */
const organizationId = () =>
  text("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/* ------------------------------------------------------------------ */
/* Tickets                                                             */
/* ------------------------------------------------------------------ */

export const tickets = pgTable(
  "tickets",
  {
    organizationId: organizationId(),
    /**
     * Human-facing id used in URLs: "HND-12". Unique within a workspace only:
     * every workspace starts at HND-1, so the key is (organization_id, id).
     */
    id: text("id").notNull(),
    /** The number behind the display id, from organizations.next_ticket_number. */
    number: integer("number").notNull(),
    subject: text("subject").notNull(),
    description: text("description").notNull(),
    status: ticketStatusEnum("status").notNull().default("open"),
    priority: ticketPriorityEnum("priority").notNull().default("medium"),
    category: ticketCategoryEnum("category").notNull().default("other"),
    /**
     * Customer who opened the ticket (auth.user.id). Null once that account is
     * deleted: the ticket and its thread stay as support history, and the
     * name/email snapshot below still says who it was.
     */
    creatorId: text("creator_id"),
    /** Snapshot of the customer's details for list rendering without a join. */
    creatorName: text("creator_name").notNull(),
    creatorEmail: text("creator_email").notNull(),
    assigneeId: text("assignee_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    slaDeadline: timestamp("sla_deadline", { withTimezone: true }).notNull(),
    /** Last reply preview, maintained by the reply action. */
    preview: text("preview").notNull().default(""),
    /** True until the owner (customer) or assignee has read the latest reply. */
    unreadForCustomer: boolean("unread_for_customer").notNull().default(false),
    unreadForAdmin: boolean("unread_for_admin").notNull().default(true),
  },
  (t) => [
    primaryKey({ name: "tickets_pkey", columns: [t.organizationId, t.id] }),
    unique("tickets_org_number_unique").on(t.organizationId, t.number),
    // ON DELETE SET NULL ("creator_id") / ("assignee_id"): see the note at the top.
    foreignKey({
      name: "tickets_creator_fk",
      columns: [t.organizationId, t.creatorId],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("set null"),
    foreignKey({
      name: "tickets_assignee_fk",
      columns: [t.organizationId, t.assigneeId],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("set null"),
    index("tickets_org_creator_idx").on(t.organizationId, t.creatorId),
    index("tickets_org_assignee_idx").on(t.organizationId, t.assigneeId),
    index("tickets_org_status_idx").on(t.organizationId, t.status),
    index("tickets_org_updated_idx").on(t.organizationId, t.updatedAt),
    // Full-text search over past tickets, used to find answers for AI reply
    // drafts. Combined with tickets_org_status_idx for the workspace filter.
    index("tickets_search_idx").using(
      "gin",
      sql`to_tsvector('english', ${t.subject} || ' ' || ${t.description})`,
    ),
  ],
);

export const ticketReplies = pgTable(
  "ticket_replies",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    ticketId: text("ticket_id").notNull(),
    authorId: text("author_id"),
    /** Denormalised so a deleted account does not blank out the thread. */
    authorName: text("author_name").notNull(),
    authorRole: text("author_role").notNull(),
    kind: ticketReplyKindEnum("kind").notNull(),
    body: text("body"),
    /** For kind="system", e.g. "Status changed to Pending". */
    event: text("event"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("ticket_replies_org_id_unique").on(t.organizationId, t.id),
    foreignKey({
      name: "ticket_replies_ticket_fk",
      columns: [t.organizationId, t.ticketId],
      foreignColumns: [tickets.organizationId, tickets.id],
    }).onDelete("cascade"),
    // ON DELETE SET NULL ("author_id"): see the note at the top.
    foreignKey({
      name: "ticket_replies_author_fk",
      columns: [t.organizationId, t.authorId],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("set null"),
    index("ticket_replies_ticket_idx").on(t.organizationId, t.ticketId, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Attachments                                                         */
/* ------------------------------------------------------------------ */

/**
 * Files attached to a ticket or to a single reply.
 *
 * `data` holds the bytes; `size` and `checksum` let us reject oversized or
 * corrupted uploads without reading the blob out. Internal-note attachments
 * inherit the reply's visibility, so the DAL filters them alongside replies.
 */
export const attachments = pgTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    ticketId: text("ticket_id").notNull(),
    /** Null when the file was attached at ticket-creation time. */
    replyId: text("reply_id"),
    uploaderId: text("uploader_id"),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    /** sha256 of the bytes, used to detect truncated transfers. */
    checksum: text("checksum").notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "attachments_ticket_fk",
      columns: [t.organizationId, t.ticketId],
      foreignColumns: [tickets.organizationId, tickets.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "attachments_reply_fk",
      columns: [t.organizationId, t.replyId],
      foreignColumns: [ticketReplies.organizationId, ticketReplies.id],
    }).onDelete("cascade"),
    // ON DELETE SET NULL ("uploader_id"): see the note at the top.
    foreignKey({
      name: "attachments_uploader_fk",
      columns: [t.organizationId, t.uploaderId],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("set null"),
    index("attachments_ticket_idx").on(t.organizationId, t.ticketId, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Activity log                                                        */
/* ------------------------------------------------------------------ */

export const activityLog = pgTable(
  "activity_log",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    actorId: text("actor_id"),
    actorName: text("actor_name").notNull(),
    kind: activityKindEnum("kind").notNull(),
    action: text("action").notNull(),
    target: text("target").notNull(),
    href: text("href"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // ON DELETE SET NULL ("actor_id"): see the note at the top.
    foreignKey({
      name: "activity_log_actor_fk",
      columns: [t.organizationId, t.actorId],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("set null"),
    index("activity_log_org_created_idx").on(t.organizationId, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    userId: text("user_id").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    href: text("href").notNull(),
    tone: notificationToneEnum("tone").notNull().default("info"),
    read: boolean("read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "notifications_user_fk",
      columns: [t.organizationId, t.userId],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("cascade"),
    index("notifications_user_idx").on(t.organizationId, t.userId, t.createdAt),
  ],
);

/**
 * Messages from the public contact form. Platform-level, not per workspace:
 * the form lives on the root marketing site, and these move to the
 * super-admin console in step 7.
 */
export const contactMessages = pgTable(
  "contact_messages",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    topic: text("topic").notNull(),
    message: text("message").notNull(),
    /** Null until a signed-in user's message is tied to their account. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("contact_messages_created_idx").on(t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* AI suggestions                                                      */
/* ------------------------------------------------------------------ */

export const aiSuggestionKindEnum = pgEnum("ai_suggestion_kind", ["triage", "draft"]);

export const aiSuggestionStatusEnum = pgEnum("ai_suggestion_status", [
  "pending",
  "applied",
  "dismissed",
  "failed",
]);

/**
 * Every AI suggestion, and what an agent did with it.
 *
 * The AI never changes a ticket by itself: it writes a row here, and an agent
 * applies or dismisses it. Keeping the decision alongside the model and prompt
 * version turns "is the AI any good?" into a query (acceptance rate per prompt
 * version) instead of a guess.
 */
export const aiSuggestions = pgTable(
  "ai_suggestions",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    ticketId: text("ticket_id").notNull(),
    kind: aiSuggestionKindEnum("kind").notNull(),
    status: aiSuggestionStatusEnum("status").notNull().default("pending"),
    /** The validated, rule-checked output (TriageSuggestion or CheckedDraft). */
    payload: jsonb("payload"),
    /** Why the call failed, for status = failed. */
    error: text("error"),
    model: text("model"),
    promptVersion: text("prompt_version").notNull(),
    latencyMs: integer("latency_ms"),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "ai_suggestions_ticket_fk",
      columns: [t.organizationId, t.ticketId],
      foreignColumns: [tickets.organizationId, tickets.id],
    }).onDelete("cascade"),
    // ON DELETE SET NULL ("decided_by"): see the note at the top.
    foreignKey({
      name: "ai_suggestions_decided_by_fk",
      columns: [t.organizationId, t.decidedBy],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("set null"),
    index("ai_suggestions_ticket_idx").on(t.organizationId, t.ticketId, t.kind, t.createdAt),
  ],
);

export type AiSuggestionRow = typeof aiSuggestions.$inferSelect;

/**
 * Rate-limit counters, shared by every server instance (lib/rate-limit.ts).
 * One row per key and window; the daily maintenance job deletes expired rows.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  /** When the current window ends; the next hit after it starts a new one. */
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * AI calls per workspace per day (UTC). Every workspace shares one model API
 * key, so usage is counted, and capped, per workspace: one busy workspace must
 * not exhaust the quota for everyone (docs/multi-tenancy.md §9.2). Written
 * only through lib/ai/usage.ts, which counts and checks the limit in one
 * statement.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    organizationId: organizationId(),
    day: date("day", { mode: "string" }).notNull(),
    calls: integer("calls").notNull().default(0),
    triageCalls: integer("triage_calls").notNull().default(0),
    draftCalls: integer("draft_calls").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "ai_usage_pkey", columns: [t.organizationId, t.day] })],
);

/* ------------------------------------------------------------------ */
/* Custom domains (docs/multi-tenancy.md §14)                          */
/* ------------------------------------------------------------------ */

export const domainStatusEnum = pgEnum("domain_status", ["pending", "active"]);

/**
 * An optional second address for a workspace, such as receipts.acme.com next
 * to acme.handly.com. "pending" until its CNAME record is seen pointing at
 * Handly; "active" once it is, and from then on it is the workspace's main
 * address. One per workspace; a hostname belongs to at most one workspace.
 */
export const domains = pgTable(
  "domains",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId().unique("domains_organization_unique"),
    /** Lowercase, no port. */
    hostname: text("hostname").notNull().unique("domains_hostname_unique"),
    status: domainStatusEnum("status").notNull().default("pending"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    /** Why the last check failed, shown to the workspace. */
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export type DomainRow = typeof domains.$inferSelect;

/* ------------------------------------------------------------------ */
/* Staff invitations (used from step 5)                                */
/* ------------------------------------------------------------------ */

export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    /** Stored lowercase. */
    email: text("email").notNull(),
    /** "admin" or "agent": staff are invited, customers sign themselves up. */
    role: text("role").notNull(),
    /** sha256 of the token in the invite link; the token itself is never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: text("invited_by"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // ON DELETE SET NULL ("invited_by"): see the note at the top.
    foreignKey({
      name: "invitations_invited_by_fk",
      columns: [t.organizationId, t.invitedBy],
      foreignColumns: [user.organizationId, user.id],
    }).onDelete("set null"),
    // One open invitation per address per workspace.
    uniqueIndex("invitations_open_email_unique")
      .on(t.organizationId, t.email)
      .where(sql`${t.acceptedAt} is null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Platform audit log (super-admin console, step 7)                    */
/* ------------------------------------------------------------------ */

export const platformAuditActionEnum = pgEnum("platform_audit_action", [
  "org_created",
  "org_suspended",
  "org_restored",
  "org_deleted",
  "staff_invited",
  "staff_role_changed",
  "staff_suspended",
  "staff_restored",
]);

/**
 * What platform staff did to which workspace or staff account. No foreign key
 * to the organisation: the record must outlive a deleted workspace, so the
 * slug is kept alongside the id. Staff events have no organisation; the staff
 * member they concern is in `detail` (name, email, role).
 */
export const platformAuditLog = pgTable(
  "platform_audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    action: platformAuditActionEnum("action").notNull(),
    organizationId: text("organization_id"),
    organizationSlug: text("organization_slug"),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("platform_audit_log_created_idx").on(t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Relations                                                           */
/* ------------------------------------------------------------------ */

export const organizationsRelations = relations(organizations, ({ many }) => ({
  users: many(user),
  tickets: many(tickets),
}));

export const userRelations = relations(user, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [user.organizationId],
    references: [organizations.id],
  }),
  tickets: many(tickets),
  notifications: many(notifications),
}));

export const ticketsRelations = relations(tickets, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [tickets.organizationId],
    references: [organizations.id],
  }),
  creator: one(user, { fields: [tickets.creatorId], references: [user.id] }),
  assignee: one(user, { fields: [tickets.assigneeId], references: [user.id] }),
  replies: many(ticketReplies),
}));

export const ticketRepliesRelations = relations(ticketReplies, ({ one }) => ({
  // Both columns: a ticket id alone is only unique within its workspace.
  ticket: one(tickets, {
    fields: [ticketReplies.organizationId, ticketReplies.ticketId],
    references: [tickets.organizationId, tickets.id],
  }),
  author: one(user, { fields: [ticketReplies.authorId], references: [user.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(user, { fields: [notifications.userId], references: [user.id] }),
}));

/* ------------------------------------------------------------------ */
/* Inferred types                                                      */
/* ------------------------------------------------------------------ */

export type TicketRow = typeof tickets.$inferSelect;
export type NewTicketRow = typeof tickets.$inferInsert;
export type TicketReplyRow = typeof ticketReplies.$inferSelect;
export type NewTicketReplyRow = typeof ticketReplies.$inferInsert;
export type ActivityRow = typeof activityLog.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type UserRow = typeof user.$inferSelect;
