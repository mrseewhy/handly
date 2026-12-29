"use server";

import { revalidateTenantPath } from "@/lib/data/revalidate";
import { requireStaff } from "@/lib/data/dal/session";
import { rateLimit } from "@/lib/rate-limit";
import {
  AI_LIMIT_REACHED,
  decideSuggestion,
  findSimilarResolved,
  getPublicThread,
  getSuggestion,
  getTicketForAi,
  reserveAiCall,
  saveSuggestion,
} from "@/lib/data/dal/ai";
import { runDraft } from "@/lib/ai/pipeline";
import { aiFailureMessage, triageTicket } from "@/lib/ai/triage-job";
import { geminiGenerate, isAiConfigured } from "@/lib/ai/gemini";
import type { CheckedDraft, TriageSuggestion } from "@/lib/ai/guardrails";
import { updateTicket, type ActionResult } from "@/lib/data/actions/tickets";

/* ------------------------------------------------------------------ */
/* Triage                                                              */
/* ------------------------------------------------------------------ */

export async function rerunTriage(ticketId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireStaff();
  } catch {
    return { ok: false, error: "Only staff can run triage." };
  }
  if (!isAiConfigured()) {
    return { ok: false, error: "AI features are off: GEMINI_API_KEY is not set." };
  }
  // Per workspace and ticket: HND-12 exists in every workspace.
  const limit = await rateLimit(`ai-triage:${actor.organizationId}:${ticketId}`, { limit: 5, windowMs: 60_000 });
  if (!limit.ok) return { ok: false, error: `Try again in ${limit.retryAfter}s.` };

  await triageTicket({ organizationId: actor.organizationId, ticketId });
  await revalidateTenantPath(`/admin/tickets/${ticketId}`);
  return { ok: true, data: undefined };
}

/**
 * Applies a triage suggestion through the normal update path, so the change is
 * logged, notified and audited exactly like a manual one.
 */
export async function applyTriage(suggestionId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireStaff();
  } catch {
    return { ok: false, error: "Only staff can apply triage." };
  }

  const row = await getSuggestion(actor.organizationId, suggestionId);
  if (!row || row.kind !== "triage" || row.status !== "pending" || !row.payload) {
    return { ok: false, error: "That suggestion is no longer available." };
  }
  const suggestion = row.payload as TriageSuggestion;

  const result = await updateTicket({
    displayId: row.ticketId,
    priority: suggestion.priority,
    category: suggestion.category,
  });
  if (!result.ok) return result;

  await decideSuggestion(actor.organizationId, suggestionId, "applied", actor.id);
  await revalidateTenantPath(`/admin/tickets/${row.ticketId}`);
  return { ok: true, data: undefined };
}

export async function dismissTriage(suggestionId: string): Promise<ActionResult> {
  let actor;
  try {
    actor = await requireStaff();
  } catch {
    return { ok: false, error: "Only staff can dismiss triage." };
  }
  const row = await getSuggestion(actor.organizationId, suggestionId);
  if (!row) return { ok: false, error: "That suggestion is no longer available." };

  await decideSuggestion(actor.organizationId, suggestionId, "dismissed", actor.id);
  await revalidateTenantPath(`/admin/tickets/${row.ticketId}`);
  return { ok: true, data: undefined };
}

/* ------------------------------------------------------------------ */
/* Reply drafts                                                        */
/* ------------------------------------------------------------------ */

export type DraftResult = CheckedDraft & { suggestionId: string };

export async function draftReply(ticketId: string): Promise<ActionResult<DraftResult>> {
  let actor;
  try {
    actor = await requireStaff();
  } catch {
    return { ok: false, error: "Only staff can draft replies." };
  }
  if (!isAiConfigured()) {
    return { ok: false, error: "AI features are off: GEMINI_API_KEY is not set." };
  }
  const limit = await rateLimit(`ai-draft:${actor.id}`, { limit: 10, windowMs: 60_000 });
  if (!limit.ok) return { ok: false, error: `Too many drafts. Try again in ${limit.retryAfter}s.` };

  const ticket = await getTicketForAi(actor.organizationId, ticketId);
  if (!ticket) return { ok: false, error: "That ticket no longer exists." };

  // Each model call takes a slot of the workspace's daily allowance.
  if (!(await reserveAiCall(actor.organizationId, "draft"))) {
    return { ok: false, error: AI_LIMIT_REACHED };
  }

  const [thread, similar] = await Promise.all([
    getPublicThread(actor.organizationId, ticketId),
    findSimilarResolved(actor.organizationId, ticket),
  ]);

  try {
    const run = await runDraft(
      {
        ticketId,
        customerName: ticket.creatorName,
        customerEmail: ticket.creatorEmail,
        subject: ticket.subject,
        thread: thread.length > 0 ? thread : [{ from: "customer", body: ticket.description }],
        examples: similar.examples,
        exampleNames: similar.names,
        workspace: ticket.workspace,
      },
      geminiGenerate,
    );
    const suggestionId = await saveSuggestion({
      organizationId: actor.organizationId,
      ticketId,
      kind: "draft",
      payload: run.draft,
      model: run.model,
      latencyMs: run.latencyMs,
    });
    if (run.draft.blocked) {
      return {
        ok: false,
        error: run.draft.warnings.find((w) => w.code === "other_customer")?.message ?? "Draft blocked.",
      };
    }
    return { ok: true, data: { ...run.draft, suggestionId } };
  } catch (error) {
    await saveSuggestion({
      organizationId: actor.organizationId,
      ticketId,
      kind: "draft",
      error: aiFailureMessage(error),
    });
    return { ok: false, error: aiFailureMessage(error) };
  }
}

/**
 * Records what the agent did with a draft, so drafts can be measured too.
 *
 * `used` means it went out as a public reply. When `sentBody` is given, the
 * payload also records whether it was sent unchanged, so "accepted" can be
 * told apart from "rewritten from scratch".
 */
export async function markDraftUsed(
  suggestionId: string,
  used: boolean,
  sentBody?: string,
): Promise<void> {
  try {
    const actor = await requireStaff();
    let sentUnchanged: boolean | undefined;
    if (used && sentBody !== undefined) {
      const row = await getSuggestion(actor.organizationId, suggestionId);
      const reply = (row?.payload as CheckedDraft | null)?.reply;
      if (row?.kind === "draft" && reply !== undefined) {
        sentUnchanged = sentBody.trim() === reply.trim();
      }
    }
    await decideSuggestion(actor.organizationId, suggestionId, used ? "applied" : "dismissed", actor.id, {
      sentUnchanged,
    });
  } catch {
    // Measurement only; never block sending a reply on it.
  }
}
