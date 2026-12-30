import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { organizations, user } from "@/lib/db/schema";
import { workspaceOrigin } from "@/lib/domains/address";
import { sendEmail } from "@/lib/email/send";
import { ticketEmail, type TicketEmailEvent } from "@/lib/email/templates";
import { isStaff, normaliseRole } from "@/lib/roles";

/**
 * Emails people about a ticket, next to the in-app notification they get.
 *
 * Call it from `after()`, once the change has committed: nobody waits on the
 * email provider, and a failed send never fails the reply it is about.
 *
 * Only active accounts in this workspace with a confirmed address are
 * emailed, never the person who made the change, and each gets a link to the
 * side of the app they can open.
 */
export async function sendTicketEmails(input: {
  organizationId: string;
  ticketId: string;
  subject: string;
  /** Who made the change; null when the email is about their own action (a receipt). */
  actorId: string | null;
  /** Nulls (e.g. a deleted customer) are skipped. */
  userIds: (string | null)[];
  event: TicketEmailEvent;
}): Promise<void> {
  try {
    const ids = [...new Set(input.userIds)].filter((id): id is string => Boolean(id) && id !== input.actorId);
    if (ids.length === 0) return;

    const [recipients, [organization]] = await Promise.all([
      db
        .select({ email: user.email, role: user.role })
        .from(user)
        .where(
          and(
            eq(user.organizationId, input.organizationId),
            inArray(user.id, ids),
            eq(user.emailVerified, true),
            isNull(user.suspendedAt),
          ),
        ),
      db
        .select({ name: organizations.name, slug: organizations.slug })
        .from(organizations)
        .where(eq(organizations.id, input.organizationId))
        .limit(1),
    ]);
    if (recipients.length === 0 || !organization) return;

    const origin = await workspaceOrigin(organization.slug);
    // One at a time: providers limit requests per second.
    for (const recipient of recipients) {
      const area = isStaff(normaliseRole(recipient.role)) ? "admin" : "dashboard";
      await sendEmail({
        ...ticketEmail({
          workspace: organization.name,
          ticketId: input.ticketId,
          subject: input.subject,
          link: `${origin}/${area}/tickets/${input.ticketId}`,
          event: input.event,
        }),
        to: recipient.email,
        tag: `ticket-${input.event.type.replace("_", "-")}`,
      });
    }
  } catch (error) {
    console.error(`[email] could not email about ticket ${input.ticketId}`, error);
  }
}
