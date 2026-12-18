import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { marketingFaq, pricingPlans } from "@/lib/marketing-content";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Pricing · Handly",
};

export default function PricingPage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pb-12 pt-14 md:px-8 lg:pt-20">
        <h1 className="font-display max-w-3xl text-5xl text-foreground md:text-6xl">
          Pay for the people who answer
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
          Seats are for owners, admins and agents. Customers and tickets are never counted.
        </p>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20 md:px-8">
        <div className="grid overflow-hidden rounded-lg ring-1 ring-border lg:grid-cols-3">
          {pricingPlans.map((plan, i) => (
            <div
              key={plan.name}
              className={cn(
                "flex flex-col p-7",
                plan.highlight ? "bg-primary text-primary-foreground" : "bg-surface",
                i > 0 && "border-t border-border lg:border-l lg:border-t-0",
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-heading text-2xl">{plan.name}</h2>
                {plan.badge && (
                  <span className="rounded-sm bg-accent px-2 py-0.5 text-[13px] font-medium text-accent-foreground">
                    {plan.badge}
                  </span>
                )}
              </div>
              <p
                className={cn(
                  "mt-2 text-[15px]",
                  plan.highlight ? "text-primary-foreground/80" : "text-muted-foreground",
                )}
              >
                {plan.description}
              </p>
              <p className="mt-7 flex items-baseline gap-2">
                <span className="font-ticket text-5xl font-bold leading-none">{plan.price}</span>
                {plan.period && (
                  <span
                    className={cn(
                      "text-sm",
                      plan.highlight ? "text-primary-foreground/80" : "text-muted-foreground",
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
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        plan.highlight ? "text-accent" : "text-success",
                      )}
                      aria-hidden
                    />
                    {feature}
                  </li>
                ))}
              </ul>
              <ButtonLink
                href={plan.cta === "Contact us" ? "/contact" : "/register"}
                variant="secondary"
                size="lg"
                className={cn(
                  "mt-9",
                  plan.highlight && "border-transparent bg-primary-foreground text-primary hover:bg-primary-foreground/90",
                )}
              >
                {plan.cta}
              </ButtonLink>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-border bg-surface">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:px-8 lg:grid-cols-[20rem_1fr] lg:gap-16">
          <div>
            <h2 className="font-heading text-3xl text-foreground">Questions</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
              Something else on your mind?{" "}
              <Link
                href="/contact"
                className="font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary"
              >
                Send us a message
              </Link>
              .
            </p>
          </div>
          <div className="divide-y divide-border border-y border-border">
            {marketingFaq.map((item) => (
              <details key={item.question} className="group py-1 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer items-center justify-between gap-4 rounded-sm py-4 text-[17px] font-medium text-foreground">
                  {item.question}
                  <span
                    className="font-ticket text-2xl leading-none text-muted-foreground transition-transform duration-200 group-open:rotate-45"
                    aria-hidden
                  >
                    +
                  </span>
                </summary>
                <p className="max-w-2xl pb-5 text-[15px] leading-relaxed text-muted-foreground">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
