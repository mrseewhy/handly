"use server";

import { randomUUID } from "node:crypto";
import { revalidateTenantPath } from "@/lib/data/revalidate";
import { after } from "next/server";
import { triageTicket } from "@/lib/ai/triage-job";
import { and, eq, inArray, isNull, like, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLog, notifications, organizations, ticketReplies, tickets, user } from "@/lib/db/schema";
import {
  requireActor,
  requirePeopleManager,
  requireStaff,
  requireTicketReader,
} from "@/lib/data/dal/session";
import {
  ASSIGNABLE_STAFF_ROLES,
  normaliseRole,
  roleLabel,
  STAFF_ROLES,
  type AssignableStaffRole,
} from "@/lib/roles";
import {
  insertAttachments,
  validateAttachmentSet,
  type NewAttachment,
} from "@/lib/data/dal/attachments";
import { staffIds, notifyUsers } from "@/lib/data/dal/notify";
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketCategory,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/ticket-config";
import { sendTicketEmails } from "@/lib/email/ticket-emails";
import { rateLimit } from "@/lib/rate-limit";
import {
  CUSTOMER_REPLY_LIMIT,
  isDoneStatus,
  MESSAGE_MAX_LENGTH,
  NEW_TICKET_LIMIT,
  resolvedAtFor,
  slaDeadlineFor,
  SUBJECT_MAX_LENGTH,
} from "@/lib/ticket-rules";

/* ------------------------------------------------------------------ */
/* Result type                                                         */
/* ------------------------------------------------------------------ */

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

function fail(error: string, fieldErrors?: Record<string, string>): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

/* ------------------------------------------------------------------ */
/* Create a ticket (customer)                                          */
/* ------------------------------------------------------------------ */

export interface CreateTicketInput {
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  /** Optional files sent with the first message. */
  files?: NewAttachment[];
}

export async function createTicket(
  input: CreateTicketInput,
): Promise<ActionResult<{ displayId: string }>> {
  let actor;
  try {
    actor = await requireActor();
  } catch {
    return fail("You must be signed in to create a ticket.");
  }

  // A confirmed email address is required to open a ticket, so replies reach
  // a real inbox and nobody files tickets under someone else's address.
  if (!actor.emailVerified) {
    return fail("Confirm your email address before opening a ticket. Use the link we emailed you, or send a new one from the banner.");
  }

  const subject = input.subject?.trim() ?? "";
  const description = input.description?.trim() ?? "";

  const fieldErrors: Record<string, string> = {};
  if (subject.length < 5) fieldErrors.subject = "Enter a subject of at least 5 characters.";
  if (subject.length > SUBJECT_MAX_LENGTH) fieldErrors.subject = `Subjects are limited to ${SUBJECT_MAX_LENGTH} characters.`;
  if (description.length < 15) fieldErrors.description = "Add at least 15 characters of detail.";
  if (description.length > MESSAGE_MAX_LENGTH) fieldErrors.description = "Descriptions are limited to 10,000 characters.";
  if (!TICKET_CATEGORIES.includes(input.category)) fieldErrors.category = "Choose a category.";
  if (!TICKET_PRIORITIES.includes(input.priority)) fieldErrors.priority = "Choose a priority.";
  if (Object.keys(fieldErrors).length > 0) {
    return fail("Please fix the highlighted fields.", fieldErrors);
  }

  const files = input.files ?? [];
  const fileProblem = validateAttachmentSet(files);
  if (fileProblem) return fail(fileProblem);

  const limit = await rateLimit(`create-ticket:${actor.id}`, NEW_TICKET_LIMIT);
  if (!limit.ok) {
    return fail(`You've opened a lot of tickets in the last hour. Try again in ${Math.ceil(limit.retryAfter / 60)} minute(s), or add to a ticket you already have.`);
  }

  const now = new Date();
  const slaDeadline = slaDeadlineFor(now, input.priority);
  const preview = description.length > 80 ? `${description.slice(0, 80)}…` : description;
  const replyId = randomUUID();
  const activityId = randomUUID();

  const organizationId = actor.organizationId;
  let displayId = "";
  let staff: string[] = [];

  await db.transaction(async (tx) => {
    // Take this workspace's next number. The UPDATE locks the organisation
    // row until the transaction ends, so concurrent tickets in one workspace
    // get distinct, gap-free numbers while other workspaces are not blocked.
    const [counter] = await tx
      .update(organizations)
      .set({ nextTicketNumber: sql`${organizations.nextTicketNumber} + 1` })
      .where(eq(organizations.id, organizationId))
      .returning({ number: sql<number>`${organizations.nextTicketNumber} - 1` });
    if (!counter) throw new Error(`Organisation ${organizationId} not found.`);

    displayId = `HND-${counter.number}`;

    await tx.insert(tickets).values({
      organizationId,
      id: displayId,
      number: counter.number,
      subject,
      description,
      status: "open",
      priority: input.priority,
      category: input.category,
      creatorId: actor.id,
      creatorName: actor.name,
      creatorEmail: actor.email,
      createdAt: now,
      updatedAt: now,
      slaDeadline,
      preview,
      unreadForCustomer: false,
      unreadForAdmin: true,
    });

    await tx.insert(ticketReplies).values({
      id: replyId,
      organizationId: actor.organizationId,
      ticketId: displayId,
      authorId: actor.id,
      authorName: actor.name,
      authorRole: actor.role,
      kind: "customer",
      body: description,
      createdAt: now,
    });

    await insertAttachments(tx, {
      organizationId: actor.organizationId,
      ticketId: displayId,
      replyId,
      uploaderId: actor.id,
      files,
    });

    await tx.insert(activityLog).values({
      id: activityId,
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "ticket_created",
      action: "created ticket",
      target: `${displayId} · ${subject}`,
      href: `/admin/tickets/${displayId}`,
      createdAt: now,
    });

    // A new ticket needs a first response, so tell the people who can answer it.
    staff = await staffIds(tx, organizationId);
    await notifyUsers(tx, {
      organizationId: actor.organizationId,
      actorId: actor.id,
      userIds: staff,
      ticketId: displayId,
      title: `New ${input.priority} ticket ${displayId}`,
      body: `${actor.name}: ${subject}`,
      tone: input.priority === "urgent" ? "danger" : "info",
    });
  });

  await revalidateTenantPath("/dashboard");
  await revalidateTenantPath("/dashboard/tickets");
  await revalidateTenantPath("/admin");
  await revalidateTenantPath("/admin/tickets");
  await revalidateTenantPath("/admin/tickets/unanswered");

  // Triage runs after the response is sent, so the customer never waits on the
  // model and a model failure can never fail ticket creation.
  after(() => triageTicket({ organizationId, ticketId: displayId }));
  after(async () => {
    const about = { organizationId, ticketId: displayId, subject };
    await sendTicketEmails({ ...about, actorId: null, userIds: [actor.id], event: { type: "received" } });
    await sendTicketEmails({
      ...about,
      actorId: actor.id,
      userIds: staff,
      event: { type: "new", customerName: actor.name, priority: input.priority, message: description },
    });
  });

  return { ok: true, data: { displayId } };
}

/* ------------------------------------------------------------------ */
/* Reply to a ticket                                                   */
/* ------------------------------------------------------------------ */

export interface ReplyInput {
  displayId: string;
  body: string;
  /** Admin-only: post as an internal note instead of a public reply. */
  internal?: boolean;
  /** Files attached to this reply. */
  files?: NewAttachment[];
}

export async function replyToTicket(input: ReplyInput): Promise<ActionResult> {
  let actor;
  let isStaff: boolean;
  try {
    const reader = await requireTicketReader();
    actor = reader.actor;
    isStaff = reader.isStaff;
  } catch {
    return fail("You must be signed in to reply.");
  }

  const body = input.body?.trim() ?? "";
  const files = input.files ?? [];

  // A reply with files but no text is legitimate ("here is the log").
  if (body.length < 1 && files.length === 0) return fail("Write a reply before sending.");
  if (body.length > MESSAGE_MAX_LENGTH) return fail("Replies are limited to 10,000 characters.");
  if (input.internal && !isStaff) return fail("Only staff can post internal notes.");
  const fileProblem = validateAttachmentSet(files);
  if (fileProblem) return fail(fileProblem);

  if (!isStaff) {
    const limit = await rateLimit(`reply:${actor.id}`, CUSTOMER_REPLY_LIMIT);
    if (!limit.ok) return fail(`Too many replies. Try again in ${Math.ceil(limit.retryAfter / 60)} minute(s).`);
  }

  const now = new Date();
  const kind = input.internal ? "internal_note" : isStaff ? "agent" : "customer";
  const replyId = randomUUID();

  const outcome = await db.transaction(async (tx) => {
    // Locked until this reply commits. Status and first response below are
    // worked out from what is read here, so a status change made at the same
    // moment waits its turn instead of being overwritten.
    const [ticket] = await tx
      .select({
        id: tickets.id,
        subject: tickets.subject,
        creatorId: tickets.creatorId,
        assigneeId: tickets.assigneeId,
        firstResponseAt: tickets.firstResponseAt,
        status: tickets.status,
      })
      .from(tickets)
      .where(and(eq(tickets.organizationId, actor.organizationId), eq(tickets.id, input.displayId)))
      .limit(1)
      .for("update");

    if (!ticket) return fail("That ticket no longer exists.");
    // Customers may only reply to their own ticket.
    if (!isStaff && ticket.creatorId !== actor.id) {
      return fail("You do not have access to that ticket.");
    }

    await tx.insert(ticketReplies).values({
      id: replyId,
      organizationId: actor.organizationId,
      ticketId: ticket.id,
      authorId: actor.id,
      authorName: actor.name,
      authorRole: actor.role,
      kind,
      body,
      createdAt: now,
    });

    // Public replies bump the preview and unread flag for the other side;
    // internal notes are staff-only and must not notify the customer.
    const preview = body.length > 80 ? `${body.slice(0, 80)}…` : body;

    await tx
      .update(tickets)
      .set({
        updatedAt: now,
        ...(input.internal
          ? {}
          : {
              preview,
              // An agent reply counts as the first response.
              firstResponseAt: isStaff
                ? ticket.firstResponseAt ?? now
                : ticket.firstResponseAt,
              unreadForCustomer: isStaff,
              unreadForAdmin: !isStaff,
              // Reopen a resolved ticket when the customer replies again.
              status: !isStaff && isDoneStatus(ticket.status) ? "open" : ticket.status,
              resolvedAt: !isStaff && isDoneStatus(ticket.status) ? null : undefined,
            }),
      })
      .where(and(eq(tickets.organizationId, actor.organizationId), eq(tickets.id, ticket.id)));

    await insertAttachments(tx, {
      organizationId: actor.organizationId,
      ticketId: ticket.id,
      replyId,
      uploaderId: actor.id,
      files,
    });

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "reply",
      action: input.internal ? "added an internal note to" : "replied to",
      target: `${ticket.id} · ${ticket.subject}`,
      href: `/admin/tickets/${ticket.id}`,
      createdAt: now,
    });

    // An agent reply means every admin alert about this ticket has been dealt
    // with: the new-ticket ping, "customer replied", "you were assigned". They
    // all point at the same thread, which now has an answer. Leaving them
    // unread made the badge report work that was already picked up.
    if (isStaff && !input.internal) {
      await tx
        .update(notifications)
        .set({ read: true })
        .where(
          and(
            eq(notifications.organizationId, actor.organizationId),
            eq(notifications.read, false),
            like(notifications.href, `/admin/tickets/${ticket.id}`),
          ),
        );
    }

    // Internal notes are staff-only: never notify the customer about them.
    if (isStaff && !input.internal) {
      await notifyUsers(tx, {
        organizationId: actor.organizationId,
        actorId: actor.id,
        userIds: [ticket.creatorId],
        ticketId: ticket.id,
        title: `New reply on ${ticket.id}`,
        body: `${actor.name} replied to your ticket.`,
        tone: "info",
      });
    }

    // A customer reply needs an answer: tell the assignee, or all staff when
    // nobody owns it yet so it cannot sit unnoticed.
    const answerers = isStaff ? [] : ticket.assigneeId ? [ticket.assigneeId] : await staffIds(tx, actor.organizationId);
    if (!isStaff && !input.internal) {
      await notifyUsers(tx, {
        organizationId: actor.organizationId,
        actorId: actor.id,
        userIds: answerers,
        ticketId: ticket.id,
        title: `Customer replied on ${ticket.id}`,
        body: `${actor.name} replied to the ticket.`,
        tone: "warning",
      });
    }

    return { ok: true as const, ticket, answerers };
  });
  if (!("ticket" in outcome)) return outcome;
  const { ticket, answerers } = outcome;

  // Internal notes are staff-only and are never emailed.
  if (!input.internal) {
    after(() =>
      sendTicketEmails({
        organizationId: actor.organizationId,
        ticketId: ticket.id,
        subject: ticket.subject,
        actorId: actor.id,
        userIds: isStaff ? [ticket.creatorId] : answerers,
        event: { type: isStaff ? "agent_reply" : "customer_reply", authorName: actor.name, message: body },
      }),
    );
  }

  await revalidateTenantPath(`/dashboard/tickets/${ticket.id}`);
  await revalidateTenantPath(`/admin/tickets/${ticket.id}`);
  await revalidateTenantPath("/dashboard/tickets");
  await revalidateTenantPath("/admin/tickets");
  await revalidateTenantPath("/dashboard/notifications");

  return { ok: true, data: undefined };
}

/* ------------------------------------------------------------------ */
/* Update ticket properties (admin)                                    */
/* ------------------------------------------------------------------ */

export interface UpdateTicketInput {
  displayId: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  assigneeId?: string | null;
}

export async function updateTicket(input: UpdateTicketInput): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireStaff();
  } catch {
    return fail("Only staff can change ticket properties.");
  }

  if (input.status && !TICKET_STATUSES.includes(input.status)) {
    return fail("Unknown status.");
  }
  if (input.priority && !TICKET_PRIORITIES.includes(input.priority)) {
    return fail("Unknown priority.");
  }
  if (input.category && !TICKET_CATEGORIES.includes(input.category)) {
    return fail("Unknown category.");
  }

  // Only an active member of this workspace's team can own a ticket. Checked
  // here rather than left to the foreign key, which turns an unknown id into an
  // unhandled 500 and would accept a customer's id without complaint.
  if (input.assigneeId) {
    const [assignee] = await db
      .select({ id: user.id })
      .from(user)
      .where(
        and(
          eq(user.organizationId, actor.organizationId),
          eq(user.id, input.assigneeId),
          inArray(user.role, [...STAFF_ROLES]),
          isNull(user.suspendedAt),
        ),
      )
      .limit(1);
    if (!assignee) return fail("Tickets can only be assigned to an active teammate.");
  }

  const now = new Date();
  const events: string[] = [];
  let statusChanged = false;
  let assigneeChanged = false;

  const outcome = await db.transaction(async (tx) => {
    // Locked until this change commits, so changes and replies made at the
    // same moment build on each other (see replyToTicket).
    const [ticket] = await tx
      .select({
        id: tickets.id,
        subject: tickets.subject,
        status: tickets.status,
        priority: tickets.priority,
        category: tickets.category,
        assigneeId: tickets.assigneeId,
        creatorId: tickets.creatorId,
        createdAt: tickets.createdAt,
      })
      .from(tickets)
      .where(and(eq(tickets.organizationId, actor.organizationId), eq(tickets.id, input.displayId)))
      .limit(1)
      .for("update");
    if (!ticket) return fail("That ticket no longer exists.");

    const patch: Partial<typeof tickets.$inferInsert> = { updatedAt: now };

    if (input.status && input.status !== ticket.status) {
      patch.status = input.status;
      statusChanged = true;
      const resolvedAt = resolvedAtFor(ticket.status, input.status, now);
      if (resolvedAt !== undefined) patch.resolvedAt = resolvedAt;
      events.push(`Status changed to ${labelFor(input.status)}`);
    }
    if (input.priority && input.priority !== ticket.priority) {
      patch.priority = input.priority;
      // The SLA follows the priority: raising a low ticket to urgent must not
      // leave it with 72 hours. Measured from when the ticket was opened.
      patch.slaDeadline = slaDeadlineFor(ticket.createdAt, input.priority);
      events.push(`Priority changed to ${labelFor(input.priority)}`);
    }
    if (input.category && input.category !== ticket.category) {
      patch.category = input.category;
      events.push(`Category changed to ${labelFor(input.category)}`);
    }
    if (input.assigneeId !== undefined && input.assigneeId !== ticket.assigneeId) {
      patch.assigneeId = input.assigneeId;
      assigneeChanged = true;
      events.push(input.assigneeId ? "Ticket assigned" : "Ticket unassigned");
    }

    if (Object.keys(patch).length === 1) return { ok: true as const, ticket }; // nothing actually changed

    await tx
      .update(tickets)
      .set(patch)
      .where(and(eq(tickets.organizationId, actor.organizationId), eq(tickets.id, ticket.id)));

    for (const event of events) {
      await tx.insert(ticketReplies).values({
        id: randomUUID(),
        organizationId: actor.organizationId,
        ticketId: ticket.id,
        authorId: null,
        authorName: "System",
        authorRole: "user",
        kind: "system",
        event,
        createdAt: now,
      });
    }

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: statusChanged ? "status_change" : "assignment",
      action: await describeTicketChange(tx, actor, {
        status: statusChanged ? input.status : undefined,
        assigneeId: assigneeChanged ? input.assigneeId : undefined,
        priority: patch.priority ? input.priority : undefined,
        category: patch.category ? input.category : undefined,
      }),
      target: `${ticket.id} · ${ticket.subject}`,
      href: `/admin/tickets/${ticket.id}`,
      createdAt: now,
    });

    // The customer cares about progress on their own ticket.
    if (statusChanged && ticket.creatorId) {
      // Earlier "new reply" alerts for this thread are superseded by the status
      // change; keeping them unread would bury the news that actually matters.
      await tx
        .update(notifications)
        .set({ read: true })
        .where(
          and(
            eq(notifications.organizationId, actor.organizationId),
            eq(notifications.read, false),
            eq(notifications.userId, ticket.creatorId),
            like(notifications.href, `/dashboard/tickets/${ticket.id}`),
          ),
        );

      await notifyUsers(tx, {
        organizationId: actor.organizationId,
        actorId: actor.id,
        userIds: [ticket.creatorId],
        ticketId: ticket.id,
        title: `${ticket.id} is now ${labelFor(input.status!)}`,
        body:
          input.status === "resolved"
            ? `${actor.name} marked your ticket resolved. Reply if it is not fixed.`
            : `${actor.name} updated the status of your ticket.`,
        tone: input.status === "resolved" ? "success" : "info",
      });
    }

    // Tell the new assignee they own it now.
    if (assigneeChanged && input.assigneeId) {
      await notifyUsers(tx, {
        organizationId: actor.organizationId,
        actorId: actor.id,
        userIds: [input.assigneeId],
        ticketId: ticket.id,
        title: `You were assigned ${ticket.id}`,
        body: `${actor.name} assigned this ticket to you.`,
        tone: "info",
      });
    }

    return { ok: true as const, ticket };
  });
  if (!("ticket" in outcome)) return outcome;
  const { ticket } = outcome;

  const about = {
    organizationId: actor.organizationId,
    ticketId: ticket.id,
    subject: ticket.subject,
    actorId: actor.id,
  };
  // Other status changes are in-app only: they rarely need the customer to act.
  const done = statusChanged && (input.status === "resolved" || input.status === "closed") ? input.status : null;
  const assignee = assigneeChanged ? input.assigneeId : null;
  if (done) {
    after(() => sendTicketEmails({ ...about, userIds: [ticket.creatorId], event: { type: done, authorName: actor.name } }));
  }
  if (assignee) {
    after(() => sendTicketEmails({ ...about, userIds: [assignee], event: { type: "assigned", authorName: actor.name } }));
  }

  await revalidateTenantPath(`/admin/tickets/${ticket.id}`);
  await revalidateTenantPath("/admin/tickets");
  await revalidateTenantPath("/admin");
  return { ok: true, data: undefined };
}

function labelFor(value: string): string {
  if (value === "in_progress") return "In progress";
  if (value === "on_hold") return "On hold";
  return value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ");
}

/* ------------------------------------------------------------------ */
/* People: suspend / restore a customer                                */
/* ------------------------------------------------------------------ */

/**
 * Loads a member of the actor's workspace, or null. Every people action goes
 * through this, so an id from another workspace is simply "not found".
 */
async function findMember(organizationId: string, userId: string) {
  const [member] = await db
    .select({
      id: user.id,
      name: user.name,
      role: user.role,
      suspendedAt: user.suspendedAt,
    })
    .from(user)
    .where(and(eq(user.organizationId, organizationId), eq(user.id, userId)))
    .limit(1);
  return member ? { ...member, role: normaliseRole(member.role) } : null;
}

/** Suspends or restores an account in the workspace. Owner or admin only. */
export async function setUserSuspended(
  userId: string,
  suspended: boolean,
): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return fail("Only owners and admins can change account status.");
  }

  if (userId === actor.id) return fail("You cannot suspend your own account.");

  const target = await findMember(actor.organizationId, userId);
  if (!target) return fail("That user no longer exists.");
  if (target.role === "owner") return fail("The workspace owner cannot be suspended.");

  await db.transaction(async (tx) => {
    await tx
      .update(user)
      .set({
        suspendedAt: suspended ? new Date() : null,
        suspendedReason: suspended ? "Suspended by an administrator" : null,
        updatedAt: new Date(),
      })
      .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, userId)));

    // Suspending must end any live sessions immediately.
    if (suspended) {
      await tx.execute(sql`delete from auth.session where user_id = ${userId}`);
    }

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "user_admin",
      action: suspended ? "suspended user" : "restored user",
      target: target.name,
      href: "/admin/users",
      createdAt: new Date(),
    });
  });

  await revalidateTenantPath("/admin/users");
  await revalidateTenantPath("/admin/activity");
  return { ok: true, data: undefined };
}

/* ------------------------------------------------------------------ */
/* People: the team (owner, admins, agents)                            */
/* ------------------------------------------------------------------ */

/**
 * Adds an existing customer to the team as an agent. Owner or admin only.
 *
 * Promotion is the only path until staff invitations exist (step 5 of
 * docs/multi-tenancy.md): an owner or admin picks someone who already has an
 * account in this workspace. Agent is the starting role; the Team page can
 * raise it to admin.
 */
export async function addToTeam(userId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return fail("Only owners and admins can add teammates.");
  }

  const target = await findMember(actor.organizationId, userId);
  if (!target) return fail("That user no longer exists.");
  if (target.role !== "customer") return fail("That user is already on the team.");
  if (target.suspendedAt) return fail("Restore that account before adding it to the team.");

  await db.transaction(async (tx) => {
    await tx
      .update(user)
      .set({ role: "agent", updatedAt: new Date() })
      .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, userId)));

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "admin",
      action: "added to the team as an agent:",
      target: target.name,
      href: "/admin/admins",
      createdAt: new Date(),
    });
  });

  await revalidateTenantPath("/admin/admins");
  await revalidateTenantPath("/admin/users");
  await revalidateTenantPath("/admin/activity");
  return { ok: true, data: undefined };
}

/**
 * Switches a teammate between admin and agent. Owner or admin only; nobody
 * changes their own role, and the owner's role is never changed here
 * (ownership is transferred, a later step).
 */
export async function setStaffRole(
  userId: string,
  role: AssignableStaffRole,
): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return fail("Only owners and admins can change roles.");
  }

  if (!ASSIGNABLE_STAFF_ROLES.includes(role)) return fail("Unknown role.");
  if (userId === actor.id) return fail("You cannot change your own role.");

  const target = await findMember(actor.organizationId, userId);
  if (!target || target.role === "customer") return fail("That teammate no longer exists.");
  if (target.role === "owner") return fail("The owner's role cannot be changed.");
  if (target.role === role) return { ok: true, data: undefined };

  await db.transaction(async (tx) => {
    await tx
      .update(user)
      .set({ role, updatedAt: new Date() })
      .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, userId)));

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "admin",
      action: `changed the role to ${roleLabel(role)} for`,
      target: target.name,
      href: "/admin/admins",
      createdAt: new Date(),
    });
  });

  await revalidateTenantPath("/admin/admins");
  await revalidateTenantPath("/admin/activity");
  return { ok: true, data: undefined };
}

/**
 * Removes a teammate from the team. Owner or admin only. Demotes to customer
 * rather than deleting: their account, tickets and history stay intact.
 */
export async function removeFromTeam(userId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return fail("Only owners and admins can remove teammates.");
  }

  if (userId === actor.id) return fail("You cannot remove yourself from the team.");

  const target = await findMember(actor.organizationId, userId);
  if (!target || target.role === "customer") return fail("That teammate no longer exists.");
  if (target.role === "owner") return fail("The owner cannot be removed from the team.");

  await db.transaction(async (tx) => {
    await tx
      .update(user)
      .set({ role: "customer", updatedAt: new Date() })
      .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, userId)));

    // Tickets they owned go back to the unassigned pool rather than pointing
    // at someone who can no longer open them.
    await tx
      .update(tickets)
      .set({ assigneeId: null })
      .where(and(eq(tickets.organizationId, actor.organizationId), eq(tickets.assigneeId, userId)));

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "admin",
      action: "removed from the team:",
      target: target.name,
      href: "/admin/admins",
      createdAt: new Date(),
    });
  });

  await revalidateTenantPath("/admin/admins");
  await revalidateTenantPath("/admin/tickets");
  await revalidateTenantPath("/admin/activity");
  return { ok: true, data: undefined };
}

/**
 * Hands the workspace to an admin. Owner only. The current owner becomes an
 * admin in the same transaction, so there is always exactly one owner
 * (docs/multi-tenancy.md §6).
 */
export async function transferOwnership(userId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireActor();
  } catch {
    return fail("You must be signed in.");
  }
  if (actor.role !== "owner") return fail("Only the owner can transfer ownership.");
  if (userId === actor.id) return fail("You already own this workspace.");

  const target = await findMember(actor.organizationId, userId);
  if (!target || target.role !== "admin") return fail("Ownership can only go to an admin.");
  if (target.suspendedAt) return fail("Restore that account before making it the owner.");

  await db.transaction(async (tx) => {
    // Demote first, so the two-owners state never exists, even mid-transaction.
    await tx
      .update(user)
      .set({ role: "admin", updatedAt: new Date() })
      .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, actor.id)));
    await tx
      .update(user)
      .set({ role: "owner", updatedAt: new Date() })
      .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, userId)));

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "admin",
      action: "transferred ownership to",
      target: target.name,
      href: "/admin/admins",
      createdAt: new Date(),
    });
  });

  await revalidateTenantPath("/admin/admins");
  await revalidateTenantPath("/admin/activity");
  await revalidateTenantPath("/admin");
  return { ok: true, data: undefined };
}

/* ------------------------------------------------------------------ */
/* Notifications (all)                                                 */
/* ------------------------------------------------------------------ */

export async function markNotificationsRead(): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireActor();
  } catch {
    return fail("You must be signed in.");
  }

  await db
    .update(notifications)
    .set({ read: true })
    .where(
      and(
        eq(notifications.organizationId, actor.organizationId),
        eq(notifications.userId, actor.id),
        eq(notifications.read, false),
      ),
    );

  await revalidateTenantPath("/dashboard/notifications");
  await revalidateTenantPath("/admin");
  return { ok: true, data: undefined };
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

/** Marks a single notification read. Scoped to the caller, so ids cannot be guessed. */
export async function markNotificationRead(id: string): Promise<ActionResult> {
  const actor = await requireActor();

  await db
    .update(notifications)
    .set({ read: true })
    .where(
      and(
        eq(notifications.organizationId, actor.organizationId),
        eq(notifications.id, id),
        eq(notifications.userId, actor.id),
      ),
    );

  await revalidateTenantPath("/dashboard/notifications");
  await revalidateTenantPath("/admin/notifications");
  return { ok: true, data: undefined };
}

/**
 * The activity log's verb for a ticket change, read as "<person> <action>
 * <ticket>": "moved to Resolved", "assigned Tayo Agent to", "unassigned",
 * "set priority to High on". The most telling change wins when several
 * happen at once.
 */
async function describeTicketChange(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  actor: { id: string; organizationId: string },
  change: { status?: string; assigneeId?: string | null; priority?: string; category?: string },
): Promise<string> {
  if (change.status) return `moved to ${labelFor(change.status)}`;
  if (change.assigneeId === null) return "unassigned";
  if (change.assigneeId === actor.id) return "assigned themselves to";
  if (change.assigneeId) {
    const [assignee] = await tx
      .select({ name: user.name })
      .from(user)
      .where(and(eq(user.organizationId, actor.organizationId), eq(user.id, change.assigneeId)))
      .limit(1);
    return assignee ? `assigned ${assignee.name} to` : "assigned";
  }
  if (change.priority) return `set priority to ${labelFor(change.priority)} on`;
  if (change.category) return `set category to ${labelFor(change.category)} on`;
  return "updated";
}
