import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { ticketReplies, tickets } from "../db/schema.ts";
import type * as schema from "../db/schema.ts";
import { prepareExamples, searchTerms, type PastTicket } from "./guardrails.ts";
import type { DraftExample } from "./prompts.ts";

/**
 * Finding past answers to ground AI reply drafts in (docs/ai.md,
 * docs/multi-tenancy.md §9).
 *
 * Takes the database as a parameter rather than importing the app's client,
 * so the database tests can run it inside their rolled-back transaction and
 * prove it never crosses workspaces. The app calls it through
 * lib/data/dal/ai.ts.
 */

type Database = NodePgDatabase<typeof schema>;

export interface SimilarTickets {
  examples: DraftExample[];
  /** Names on those tickets, so the draft can be checked for leaks. */
  names: string[];
}

/**
 * Finds up to `limit` resolved tickets that look like this one and have an
 * agent answer, using Postgres full-text search (GIN index tickets_search_idx).
 *
 * Full-text search rather than embeddings: support tickets share vocabulary
 * ("invoice", "reset link", "export"), the data already lives in Postgres, and
 * it needs no second provider or vector store. Everything returned is redacted,
 * because these tickets belong to other customers.
 *
 * Only this workspace's tickets: another company's support history must never
 * reach a draft (docs/multi-tenancy.md §9.1).
 */
export async function findSimilarResolved(
  db: Database,
  organizationId: string,
  ticket: { id: string; subject: string; description: string },
  limit = 3,
): Promise<SimilarTickets> {
  const terms = searchTerms(`${ticket.subject} ${ticket.description}`);
  if (!terms) return { examples: [], names: [] };

  const doc = sql`to_tsvector('english', ${tickets.subject} || ' ' || ${tickets.description})`;
  const query = sql`to_tsquery('english', ${terms})`;

  const matches = await db
    .select({
      id: tickets.id,
      subject: tickets.subject,
      description: tickets.description,
      creatorName: tickets.creatorName,
      rank: sql<number>`ts_rank(${doc}, ${query})`,
    })
    .from(tickets)
    .where(
      and(
        eq(tickets.organizationId, organizationId),
        inArray(tickets.status, ["resolved", "closed"]),
        sql`${tickets.id} <> ${ticket.id}`,
        sql`${doc} @@ ${query}`,
      ),
    )
    .orderBy(desc(sql`ts_rank(${doc}, ${query})`))
    .limit(limit * 2);

  if (matches.length === 0) return { examples: [], names: [] };

  // The most recent public agent answer on each match; internal notes excluded.
  const answers = await db
    .select({
      ticketId: ticketReplies.ticketId,
      body: ticketReplies.body,
      authorName: ticketReplies.authorName,
      createdAt: ticketReplies.createdAt,
    })
    .from(ticketReplies)
    .where(
      and(
        eq(ticketReplies.organizationId, organizationId),
        inArray(
          ticketReplies.ticketId,
          matches.map((m) => m.id),
        ),
        eq(ticketReplies.kind, "agent"),
      ),
    )
    .orderBy(desc(ticketReplies.createdAt));

  const latest = new Map<string, string>();
  for (const a of answers) {
    if (a.body?.trim() && !latest.has(a.ticketId)) latest.set(a.ticketId, a.body);
  }

  const rows: PastTicket[] = [];
  for (const m of matches) {
    const answer = latest.get(m.id);
    if (!answer) continue;
    rows.push({
      id: m.id,
      subject: m.subject,
      description: m.description,
      answer,
      customerName: m.creatorName,
    });
    if (rows.length === limit) break;
  }

  return prepareExamples(rows);
}
