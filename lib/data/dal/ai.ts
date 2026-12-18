import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiSuggestions, ticketReplies, tickets } from "@/lib/db/schema";
import { prepareExamples, searchTerms, type PastTicket } from "@/lib/ai/guardrails";
import type { CheckedDraft, TriageSuggestion } from "@/lib/ai/guardrails";
import type { DraftExample } from "@/lib/ai/prompts";
import { PROMPT_VERSION } from "@/lib/ai/prompts";

/* ------------------------------------------------------------------ */
/* Reading suggestions                                                 */
/* ------------------------------------------------------------------ */

export interface TriageView {
  id: string;
  status: "pending" | "applied" | "dismissed" | "failed";
  suggestion: TriageSuggestion | null;
  error: string | null;
  model: string | null;
  createdAt: string;
}

/*
 * Every function here takes the workspace explicitly and filters on it. They
 * are called from staff-only server actions (with the actor's workspace) and
 * from the background triage job (with the ticket's workspace).
 */

/** Latest triage suggestion for a ticket. Callers must already be staff. */
export async function getLatestTriage(
  organizationId: string,
  ticketId: string,
): Promise<TriageView | null> {
  let row;
  try {
    [row] = await db
      .select()
      .from(aiSuggestions)
      .where(
        and(
          eq(aiSuggestions.organizationId, organizationId),
          eq(aiSuggestions.ticketId, ticketId),
          eq(aiSuggestions.kind, "triage"),
        ),
      )
      .orderBy(desc(aiSuggestions.createdAt))
      .limit(1);
  } catch (error) {
    // The AI panel is optional; a missing migration must not take down the ticket page.
    console.error("Could not load AI triage (has migration 0004 been applied?)", error);
    return null;
  }
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    suggestion: (row.payload as TriageSuggestion | null) ?? null,
    error: row.error,
    model: row.model,
    createdAt: row.createdAt.toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Writing suggestions                                                 */
/* ------------------------------------------------------------------ */

export async function saveSuggestion(input: {
  organizationId: string;
  ticketId: string;
  kind: "triage" | "draft";
  payload?: TriageSuggestion | CheckedDraft;
  error?: string;
  model?: string;
  latencyMs?: number;
}): Promise<string> {
  const id = randomUUID();
  await db.insert(aiSuggestions).values({
    id,
    organizationId: input.organizationId,
    ticketId: input.ticketId,
    kind: input.kind,
    status: input.error ? "failed" : "pending",
    payload: input.payload ?? null,
    error: input.error ?? null,
    model: input.model ?? null,
    promptVersion: PROMPT_VERSION,
    latencyMs: input.latencyMs ?? null,
  });
  return id;
}

export async function decideSuggestion(
  organizationId: string,
  id: string,
  status: "applied" | "dismissed",
  actorId: string,
  extra: { sentUnchanged?: boolean } = {},
): Promise<void> {
  await db
    .update(aiSuggestions)
    .set({
      status,
      decidedBy: actorId,
      decidedAt: new Date(),
      // Merged into the stored draft so acceptance can be split by "sent as is".
      ...(extra.sentUnchanged !== undefined
        ? {
            payload: sql`coalesce(${aiSuggestions.payload}, '{}'::jsonb) || ${JSON.stringify({ sentUnchanged: extra.sentUnchanged })}::jsonb`,
          }
        : {}),
    })
    .where(
      and(
        eq(aiSuggestions.organizationId, organizationId),
        eq(aiSuggestions.id, id),
        eq(aiSuggestions.status, "pending"),
      ),
    );
}

export async function getSuggestion(organizationId: string, id: string) {
  const [row] = await db
    .select()
    .from(aiSuggestions)
    .where(and(eq(aiSuggestions.organizationId, organizationId), eq(aiSuggestions.id, id)))
    .limit(1);
  return row ?? null;
}

/* ------------------------------------------------------------------ */
/* Inputs for the model                                                */
/* ------------------------------------------------------------------ */

export async function getTicketForAi(organizationId: string, ticketId: string) {
  const [ticket] = await db
    .select({
      id: tickets.id,
      subject: tickets.subject,
      description: tickets.description,
      category: tickets.category,
      priority: tickets.priority,
      creatorName: tickets.creatorName,
      creatorEmail: tickets.creatorEmail,
    })
    .from(tickets)
    .where(and(eq(tickets.organizationId, organizationId), eq(tickets.id, ticketId)))
    .limit(1);
  return ticket ?? null;
}

/**
 * The customer-visible thread. Internal notes are left out on purpose: a draft
 * is written for the customer, so staff-only content must never be its source.
 */
export async function getPublicThread(organizationId: string, ticketId: string) {
  const rows = await db
    .select({ kind: ticketReplies.kind, body: ticketReplies.body })
    .from(ticketReplies)
    .where(
      and(
        eq(ticketReplies.organizationId, organizationId),
        eq(ticketReplies.ticketId, ticketId),
        inArray(ticketReplies.kind, ["customer", "agent"]),
      ),
    )
    .orderBy(asc(ticketReplies.createdAt));

  return rows
    .filter((r): r is { kind: "customer" | "agent"; body: string } => !!r.body?.trim())
    .map((r) => ({ from: r.kind, body: r.body.slice(0, 4_000) }));
}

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
