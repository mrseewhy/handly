"use client";

import { useId, useState } from "react";
import { Check } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { currencies, pricingPlans, type Currency } from "@/lib/marketing-content";

/**
 * Plan table with a dollar/naira switch. Only Free can be chosen today (there
 * is no payment gateway yet): any other plan opens a dialog that says so and
 * points to Free.
 */
export function PricingPlans() {
  const [currency, setCurrency] = useState<Currency>("USD");
  const [chosen, setChosen] = useState<string | null>(null);
  const titleId = useId();

  return (
    <>
      <fieldset className="mb-6 flex items-center gap-3">
        <legend className="sr-only">Show prices in</legend>
        <span aria-hidden className="text-sm text-muted-foreground">
          Prices in
        </span>
        <div className="inline-flex rounded-md bg-surface-muted p-1 ring-1 ring-border">
          {currencies.map((c) => (
            <label
              key={c.code}
              className={cn(
                "cursor-pointer rounded-[4px] px-3 py-1.5 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                currency === c.code
                  ? "bg-surface text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <input
                type="radio"
                name="currency"
                value={c.code}
                checked={currency === c.code}
                onChange={() => setCurrency(c.code)}
                className="sr-only"
              />
              {c.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-px overflow-hidden rounded-lg bg-border ring-1 ring-border md:grid-cols-2 lg:grid-cols-4">
        {pricingPlans.map((plan) => (
          <div
            key={plan.name}
            className={cn(
              "flex flex-col p-6",
              plan.available ? "bg-primary text-primary-foreground" : "bg-surface",
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-heading text-2xl">{plan.name}</h2>
              <span
                className={cn(
                  "rounded-sm px-2 py-0.5 text-[13px] font-medium",
                  plan.available
                    ? "bg-accent text-accent-foreground"
                    : "bg-surface-muted text-muted-foreground",
                )}
              >
                {plan.available ? "Available now" : "Coming soon"}
              </span>
            </div>
            <p
              className={cn(
                "mt-2 text-[15px] leading-snug",
                plan.available ? "text-primary-foreground/80" : "text-muted-foreground",
              )}
            >
              {plan.description}
            </p>
            <p className="mt-7 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="font-ticket text-[2.75rem] font-bold leading-none">
                {plan.price[currency]}
              </span>
              {plan.period && (
                <span
                  className={cn(
                    "text-sm",
                    plan.available ? "text-primary-foreground/80" : "text-muted-foreground",
                  )}
                >
                  {plan.period}
                </span>
              )}
            </p>
            <ul className="mt-7 flex-1 space-y-3">
              {plan.features.map((feature) => (
                <li key={feature} className="flex items-start gap-2.5 text-[15px] leading-snug">
                  <Check
                    className={cn("mt-0.5 h-4 w-4 shrink-0", plan.available ? "text-accent" : "text-success")}
                    aria-hidden
                  />
                  {feature}
                </li>
              ))}
            </ul>
            {plan.available ? (
              <ButtonLink
                href="/register"
                variant="secondary"
                size="lg"
                className="mt-9 border-transparent bg-primary-foreground text-primary hover:bg-primary-foreground/90"
              >
                {plan.cta}
              </ButtonLink>
            ) : (
              <Button
                variant="secondary"
                size="lg"
                className="mt-9"
                onClick={() => setChosen(plan.name)}
              >
                {plan.cta}
              </Button>
            )}
          </div>
        ))}
      </div>

      <Dialog open={chosen !== null} onClose={() => setChosen(null)} labelledBy={titleId}>
        <DialogBody className="p-6">
          <h2 id={titleId} className="font-heading text-2xl text-foreground">
            Only Free is available for now
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            We haven&apos;t set up payments yet, so {chosen ? `the ${chosen} plan` : "this plan"}{" "}
            can&apos;t be chosen. Every workspace is on Free, with every feature Handly has today.
          </p>
        </DialogBody>
        <DialogFooter className="px-6">
          <Button variant="ghost" onClick={() => setChosen(null)}>
            Close
          </Button>
          <ButtonLink href="/register">Create a free workspace</ButtonLink>
        </DialogFooter>
      </Dialog>
    </>
  );
}
