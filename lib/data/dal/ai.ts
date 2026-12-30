import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiSuggestions, organizations, ticketReplies, tickets } from "@/lib/db/schema";
import { findSimilarResolved as findSimilarResolvedIn } from "@/lib/ai/similar-tickets";
import {
  getAiUsageToday as getAiUsageTodayIn,
  reserveAiCall as reserveAiCallIn,
  type AiCallKind,
  type AiUsageToday,
} from "@/lib/ai/usage";
import { isAiConfigured } from "@/lib/ai/gemini";
import { AI_OFF_MESSAGE, aiState, type AiState } from "@/lib/ai/state";
import { requireStaff } from "@/lib/data/dal/session";
import type { CheckedDraft, TriageSuggestion } from "@/lib/ai/guardrails";
import { PROMPT_VERSION } from "@/lib/ai/prompts";

/* ------------------------------------------------------------------ */
/* The switch                                                          */
/* ------------------------------------------------------------------ */

/**
 * Whether AI may run for this workspace: the server needs a model key, and
 * the workspace must not have switched AI off. Every path that sends ticket
 * text to the model checks this first.
 */
export async function getAiState(organizationId: string): Promise<AiState> {
  if (!isAiConfigured()) return aiState(false, true);
  const [row] = await db
    .select({ aiEnabled: organizations.aiEnabled })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  // An unknown workspace never reaches the model.
  return aiState(true, row?.aiEnabled ?? false);
}

/** Why AI can't run for this workspace, or null when it can. For server actions. */
export async function aiOffReason(organizationId: string): Promise<string | null> {
  const state = await getAiState(organizationId);
  return state === "on" ? null : AI_OFF_MESSAGE[state];
}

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
      // The business the ticket was sent to: the prompts name it.
      workspace: organizations.name,
    })
    .from(tickets)
    .innerJoin(organizations, eq(organizations.id, tickets.organizationId))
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

export type { SimilarTickets } from "@/lib/ai/similar-tickets";

/** Similar resolved tickets in this workspace (see lib/ai/similar-tickets.ts). */
export function findSimilarResolved(
  organizationId: string,
  ticket: { id: string; subject: string; description: string },
  limit = 3,
) {
  return findSimilarResolvedIn(db, organizationId, ticket, limit);
}

/* ------------------------------------------------------------------ */
/* Usage (see lib/ai/usage.ts)                                         */
/* ------------------------------------------------------------------ */

/** Message shown when a workspace has used today's AI allowance. */
export const AI_LIMIT_REACHED =
  "This workspace has used today's AI allowance. It resets at midnight UTC.";

/** Takes one slot of the workspace's daily AI allowance; false when it is used up. */
export function reserveAiCall(organizationId: string, kind: AiCallKind): Promise<boolean> {
  return reserveAiCallIn(db, organizationId, kind);
}

/** Today's AI usage for the signed-in staff member's workspace. */
export async function getAiUsageToday(): Promise<AiUsageToday> {
  const { organizationId } = await requireStaff();
  return getAiUsageTodayIn(db, organizationId);
}
