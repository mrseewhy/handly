import "server-only";

import { AI_LIMIT_REACHED, getAiState, getTicketForAi, reserveAiCall, saveSuggestion } from "@/lib/data/dal/ai";
import { AiOutputError, runTriage } from "@/lib/ai/pipeline";
import { AiUnavailableError, geminiGenerate } from "@/lib/ai/gemini";

/** A message safe to store and show an agent; no provider internals. */
export function aiFailureMessage(error: unknown): string {
  if (error instanceof AiUnavailableError) return error.message;
  if (error instanceof AiOutputError) return "The AI returned an answer that failed validation.";
  return "The AI request failed.";
}

/**
 * Runs triage for a ticket and stores the suggestion. Called in the background
 * after a ticket is created (see createTicket) and by the "Run again" button.
 * Never throws: a failed triage must not affect the ticket itself.
 *
 * Not a server action: it has no auth check of its own, so it lives in a
 * server-only module that only trusted server code can import.
 */
export async function triageTicket({
  organizationId,
  ticketId,
}: {
  organizationId: string;
  ticketId: string;
}): Promise<void> {
  if ((await getAiState(organizationId)) !== "on") return;
  const ticket = await getTicketForAi(organizationId, ticketId);
  if (!ticket) return;

  // The model key is shared by every workspace: each call takes a slot of
  // this workspace's daily allowance. Recorded as a failed suggestion so the
  // triage card says why there is none.
  if (!(await reserveAiCall(organizationId, "triage"))) {
    await saveSuggestion({ organizationId, ticketId, kind: "triage", error: AI_LIMIT_REACHED });
    return;
  }

  try {
    const run = await runTriage(
      {
        subject: ticket.subject,
        description: ticket.description,
        customerCategory: ticket.category,
        customerPriority: ticket.priority,
        workspace: ticket.workspace,
      },
      geminiGenerate,
    );
    await saveSuggestion({
      organizationId,
      ticketId,
      kind: "triage",
      payload: run.suggestion,
      model: run.model,
      latencyMs: run.latencyMs,
    });
  } catch (error) {
    await saveSuggestion({
      organizationId,
      ticketId,
      kind: "triage",
      error: aiFailureMessage(error),
    });
  }
}

