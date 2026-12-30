"use client";

import { useState, useTransition } from "react";
import { RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PriorityBadge } from "@/components/tickets/status-badges";
import { applyTriage, dismissTriage, rerunTriage } from "@/lib/data/actions/ai";
import { CATEGORY_LABELS, type TicketCategory, type TicketPriority } from "@/lib/ticket-config";
import { AI_OFF_MESSAGE, type AiState } from "@/lib/ai/state";
import type { TriageView } from "@/lib/data/dal/ai";

const SIGNAL_LABELS: Record<string, string> = {
  outage: "Possible outage",
  data_loss: "Possible data loss",
  security: "Security concern",
  payment_failure: "Payment failing",
  duplicate_charge: "Duplicate charge",
  legal_threat: "Legal threat",
  locked_out: "Locked out",
  angry_customer: "Frustrated customer",
};

/**
 * Shows the AI's suggested category and priority next to the ticket. Nothing
 * changes until an agent applies it, and applying goes through the same
 * update path (and audit trail) as a manual change.
 */
export function AiTriageCard({
  ticketId,
  triage,
  current,
  ai,
}: {
  ticketId: string;
  triage: TriageView | null;
  current: { category: TicketCategory; priority: TicketPriority };
  ai: AiState;
}) {
  const enabled = ai === "on";
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) setError(result.error ?? "Something went wrong.");
    });
  }

  const s = triage?.suggestion;
  const differs = s && (s.category !== current.category || s.priority !== current.priority);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">AI triage</CardTitle>
        {enabled && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => run(() => rerunTriage(ticketId))}
            disabled={pending}
            aria-label="Run triage again"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} aria-hidden />
            {triage ? "Run again" : "Run"}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {ai !== "on" && <p className="text-muted-foreground">{AI_OFF_MESSAGE[ai]}</p>}

        {enabled && !triage && (
          <p className="text-muted-foreground">No suggestion yet. New tickets are triaged automatically.</p>
        )}

        {triage?.status === "failed" && (
          <p className="text-muted-foreground">Triage failed: {triage.error}</p>
        )}

        {s && (
          <>
            <p>{s.summary}</p>

            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-[13px]">
              <dt className="text-muted-foreground">Category</dt>
              <dd>{CATEGORY_LABELS[s.category]}</dd>
              <dt className="text-muted-foreground">Priority</dt>
              <dd className="flex items-center gap-2">
                <PriorityBadge priority={s.priority} />
                {s.raisedFrom && (
                  <span className="text-muted-foreground">raised from {s.raisedFrom} by a safety rule</span>
                )}
              </dd>
              <dt className="text-muted-foreground">Confidence</dt>
              <dd className="capitalize">{s.confidence}</dd>
            </dl>

            {s.signals.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Risk signals">
                {s.signals.map((sig) => (
                  <li
                    key={sig}
                    className="rounded-full bg-warning-subtle px-2 py-0.5 text-[12px] text-foreground"
                  >
                    {SIGNAL_LABELS[sig] ?? sig}
                  </li>
                ))}
              </ul>
            )}

            {s.needsLead && (
              <p className="flex items-start gap-2 text-[13px] text-danger">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                Flag this to a team lead before replying.
              </p>
            )}

            <p className="text-[13px] text-muted-foreground">{s.reason}</p>

            {triage.status === "pending" && differs && (
              <div className="flex gap-2 pt-1">
                <Button size="sm" onClick={() => run(() => applyTriage(triage.id))} disabled={pending}>
                  Apply
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => run(() => dismissTriage(triage.id))}
                  disabled={pending}
                >
                  Dismiss
                </Button>
              </div>
            )}
            {triage.status === "pending" && !differs && (
              <p className="text-[13px] text-muted-foreground">Matches the ticket&apos;s current category and priority.</p>
            )}
            {triage.status === "applied" && <p className="text-[13px] text-muted-foreground">Applied.</p>}
            {triage.status === "dismissed" && <p className="text-[13px] text-muted-foreground">Dismissed.</p>}
          </>
        )}

        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
