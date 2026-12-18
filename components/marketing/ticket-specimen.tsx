import { Sparkles } from "lucide-react";
import { PriorityBadge, StatusBadge } from "@/components/tickets/status-badges";

/**
 * A static ticket as an agent sees it, with its stub torn off to the side and
 * the AI triage suggestion arriving after load (the page's one animation).
 * Decorative buttons are spans: nothing here is interactive.
 */
export function TicketSpecimen() {
  return (
    <figure className="relative">
      <div className="flex overflow-hidden rounded-lg bg-surface shadow-lg ring-1 ring-border">
        {/* Ticket body */}
        <div className="min-w-0 flex-1 p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            <StatusBadge status="open" />
            <span>Account</span>
            <span aria-hidden className="text-subtle-foreground">/</span>
            <span>Opened 9:14</span>
          </div>
          <h3 className="mt-4 text-xl font-semibold leading-snug tracking-tight text-foreground">
            I reset my password and now I can&apos;t sign in
          </h3>
          <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
            The reset email worked, but the new password is refused. I also got a sign-in alert
            from a city I&apos;ve never been to.
          </p>
          <p className="mt-3 text-[13px] text-subtle-foreground">Priya Raman, customer</p>

          {/* AI triage suggestion */}
          <div className="suggest-in mt-6 rounded-md border border-border bg-background p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              AI triage
              <span className="font-normal text-muted-foreground">suggests</span>
            </p>
            <dl className="mt-3 grid grid-cols-[4.75rem_1fr] items-center gap-x-3 gap-y-2 text-[13px]">
              <dt className="text-muted-foreground">Category</dt>
              <dd className="text-foreground">Account</dd>
              <dt className="self-start pt-0.5 text-muted-foreground">Priority</dt>
              <dd className="flex flex-col items-start gap-1.5">
                <PriorityBadge priority="high" />
                <span className="highlight-sweep rounded-sm px-1">raised by a safety rule</span>
              </dd>
              <dt className="self-start text-muted-foreground">Summary</dt>
              <dd className="text-foreground">Locked out after a reset; reports an unknown sign-in.</dd>
            </dl>
            <div className="mt-4 flex gap-2" aria-hidden>
              <span className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground">
                Apply
              </span>
              <span className="inline-flex h-8 items-center rounded-md border border-border-strong bg-surface px-3 text-sm font-medium text-foreground">
                Dismiss
              </span>
            </div>
          </div>
        </div>

        {/* Perforation + stub */}
        <div aria-hidden className="perforation w-3 shrink-0 border-l border-dashed border-border" />
        <div className="flex w-20 shrink-0 flex-col items-center justify-between bg-surface-muted py-6 sm:w-24">
          <span className="font-ticket text-[13px] font-semibold text-muted-foreground">HND</span>
          <span className="font-ticket text-4xl font-bold leading-none text-foreground [writing-mode:vertical-rl] sm:text-5xl">
            1044
          </span>
          <span className="text-center font-ticket text-[13px] leading-tight text-warning">
            7h 52m
            <br />
            left
          </span>
        </div>
      </div>
      <figcaption className="sr-only">
        Example ticket HND-1044 with an AI triage suggestion that raises its priority to high,
        waiting for an agent to apply or dismiss it.
      </figcaption>
    </figure>
  );
}
