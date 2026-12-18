import type { Metadata } from "next";
import Link from "next/link";
import { PricingPlans } from "@/components/marketing/pricing-plans";
import { marketingFaq } from "@/lib/marketing-content";

export const metadata: Metadata = {
  title: "Pricing · Handly",
};

export default function PricingPage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pb-12 pt-14 md:px-8 lg:pt-20">
        <h1 className="font-display max-w-3xl text-5xl text-foreground md:text-6xl">
          Free while we set up payments
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
          Every workspace is on the Free plan, with every feature Handly has today. Paid plans
          will charge per seat for the people who answer, never for customers or tickets.
        </p>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20 md:px-8">
        <PricingPlans />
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
