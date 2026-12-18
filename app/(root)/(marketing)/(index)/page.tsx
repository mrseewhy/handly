import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Check, X } from "lucide-react";
import { AddressBuilder } from "@/components/marketing/address-builder";
import { TicketSpecimen } from "@/components/marketing/ticket-specimen";
import { ButtonLink } from "@/components/ui/button";
import { aiDoes, aiNever, ticketJourney, workspaceSpec } from "@/lib/marketing-content";
import { getRootDomain } from "@/lib/tenant-host";

export const metadata: Metadata = {
  title: "Handly: a help desk with your name on the door",
};

export default async function HomePage() {
  // ROOT_DOMAIN is read at request time, not baked in at build.
  await connection();

  return (
    <>
      {/* Hero: the address you get, and a ticket as your team sees it */}
      <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 pt-14 md:px-8 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:pb-28 lg:pt-20">
        <div>
          <h1 className="font-display text-[2.75rem] text-foreground sm:text-6xl lg:text-[4.25rem]">
            A help desk with your name on the door
          </h1>
          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-muted-foreground">
            Handly gives your company its own support desk at its own address. Customers open
            tickets there, and your team answers them with AI that suggests but never sends.
          </p>
          <div className="mt-9">
            <AddressBuilder rootDomain={getRootDomain()} />
          </div>
        </div>
        <TicketSpecimen />
      </section>

      {/* One ticket's life: a real sequence, so it is numbered */}
      <section className="border-t border-border bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-20 md:px-8">
          <h2 className="font-heading max-w-xl text-3xl text-foreground md:text-4xl">
            One ticket, start to finish
          </h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-2 lg:grid-cols-4 lg:gap-8">
            {ticketJourney.map((step, i) => (
              <li key={step.title} className="border-t-2 border-foreground pt-5">
                <div className="flex items-baseline justify-between">
                  <span className="font-ticket text-4xl font-bold leading-none text-foreground">
                    {i + 1}
                  </span>
                  <span
                    className={
                      step.who === "AI"
                        ? "rounded-sm bg-accent px-1.5 text-[13px] font-medium text-accent-foreground"
                        : "text-[13px] font-medium text-muted-foreground"
                    }
                  >
                    {step.who}
                  </span>
                </div>
                <h3 className="mt-4 text-lg font-semibold text-foreground">{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* AI: what it does and what it never does */}
      <section className="border-t border-border">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 md:px-8 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <h2 className="font-heading text-3xl text-foreground md:text-4xl">
              AI that suggests, and never sends
            </h2>
            <p className="mt-5 max-w-md text-[17px] leading-relaxed text-muted-foreground">
              Triage and reply drafts are optional. When they&apos;re on, everything they produce
              waits for an agent to apply, edit or dismiss, and they only ever learn from your own
              workspace.
            </p>
            <Link
              href="/features#ai"
              className="mt-6 inline-block text-[15px] font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary"
            >
              How the AI is kept in check
            </Link>
          </div>
          <div className="grid gap-px overflow-hidden rounded-lg bg-border ring-1 ring-border sm:grid-cols-2">
            <div className="bg-surface p-6">
              <p className="text-sm font-semibold text-foreground">It does</p>
              <ul className="mt-4 space-y-3.5">
                {aiDoes.map((item) => (
                  <li key={item} className="flex gap-3 text-[15px] leading-snug text-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-surface p-6">
              <p className="text-sm font-semibold text-foreground">It never</p>
              <ul className="mt-4 space-y-3.5">
                {aiNever.map((item) => (
                  <li key={item} className="flex gap-3 text-[15px] leading-snug text-foreground">
                    <X className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* The workspace, as a spec sheet */}
      <section className="border-t border-border bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-20 md:px-8">
          <h2 className="font-heading max-w-xl text-3xl text-foreground md:text-4xl">
            What comes with every workspace
          </h2>
          <dl className="mt-10 divide-y divide-border border-y border-border">
            {workspaceSpec.map((row) => (
              <div key={row.term} className="grid gap-2 py-5 md:grid-cols-[12rem_1fr] md:gap-8">
                <dt className="font-ticket text-xl font-bold text-foreground">{row.term}</dt>
                <dd className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                  {row.detail}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Close */}
      <section className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-5 py-20 md:flex-row md:items-end md:justify-between md:px-8">
          <h2 className="font-display max-w-2xl text-4xl text-foreground md:text-5xl">
            Open your desk today
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <ButtonLink href="/register" size="lg" className="h-12 px-6">
              Create workspace
            </ButtonLink>
            <ButtonLink href="/sign-in" variant="secondary" size="lg" className="h-12 px-6">
              Sign in to yours
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  );
}
