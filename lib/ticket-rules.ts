/**
 * Pure ticket lifecycle rules: SLA deadlines and the resolved timestamp.
 *
 * Kept free of the database and the session so the server actions and the
 * unit tests run exactly the same logic.
 */
import type { TicketPriority, TicketStatus } from "./ticket-config.ts";

/** Hours to resolve by priority (designsystem.md §2.6 / support policy). */
export const SLA_HOURS: Record<TicketPriority, number> = {
  urgent: 4,
  high: 8,
  medium: 24,
  low: 72,
};

/** SLA deadline for a ticket opened at `createdAt` with `priority`. */
export function slaDeadlineFor(createdAt: Date, priority: TicketPriority): Date {
  return new Date(createdAt.getTime() + SLA_HOURS[priority] * 3_600_000);
}

const DONE: ReadonlySet<TicketStatus> = new Set<TicketStatus>(["resolved", "closed"]);

export function isDoneStatus(status: TicketStatus): boolean {
  return DONE.has(status);
}

/**
 * What `resolvedAt` should become when a ticket moves between statuses.
 *
 * - Into resolved/closed from an active status: stamped now.
 * - Between resolved and closed: unchanged (it was already resolved then).
 * - Back to any active status: cleared, so the SLA and the unanswered queue
 *   treat the ticket as live again.
 *
 * Returns `undefined` when the column should be left as it is.
 */
export function resolvedAtFor(
  from: TicketStatus,
  to: TicketStatus,
  now: Date,
): Date | null | undefined {
  if (from === to) return undefined;
  if (isDoneStatus(to)) return isDoneStatus(from) ? undefined : now;
  return isDoneStatus(from) ? null : undefined;
}
