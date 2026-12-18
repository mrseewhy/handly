import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "About · Handly",
};

const principles = [
  {
    title: "The queue tells the truth",
    body: "Status, priority and time left are on every row, so the next ticket to answer is never a guess.",
  },
  {
    title: "People decide",
    body: "AI can save your team typing, but a person chooses what reaches a customer, every time.",
  },
  {
    title: "Your desk is yours",
    body: "Your address, your customers and your history stay in your workspace, and are never used for anyone else's.",
  },
  {
    title: "Colour means something",
    body: "Colour is kept for status, priority and urgency, and always comes with a label, so it's never the only signal.",
  },
];

const practices = [
  {
    title: "Isolation is tested, not assumed",
    body: "Every database query is filtered by workspace. Tests try to read across workspaces and fail the build if they can.",
  },
  {
    title: "The AI is measured",
    body: "Triage and drafts are scored against a fixed set of cases, prompt injection included, before a prompt changes. In use, every suggestion records whether an agent applied or dismissed it.",
  },
  {
    title: "Every change is checked",
    body: "Type checks, unit tests, database tests and end-to-end browser tests run on every pull request.",
  },
];

export default function AboutPage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pb-16 pt-14 md:px-8 lg:pt-20">
        <h1 className="font-display max-w-4xl text-5xl text-foreground md:text-6xl">
          Support software should be calm
        </h1>
        <div className="mt-8 grid max-w-4xl gap-6 text-lg leading-relaxed text-muted-foreground md:grid-cols-2 md:gap-10">
          <p>
            Support teams spend their day in one tool, often with someone upset on the other end.
            Handly is built to keep that tool quiet, so what&apos;s urgent stands out and nothing
            waits unseen.
          </p>
          <p>
            Each company gets its own workspace at its own address. Customers know where to go,
            your team knows what to answer next, and the AI only ever offers help.
          </p>
        </div>
      </section>

      <section className="border-t border-border bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-20 md:px-8">
          <h2 className="font-heading text-3xl text-foreground md:text-4xl">What we hold to</h2>
          <dl className="mt-10 grid gap-x-10 gap-y-10 sm:grid-cols-2">
            {principles.map((p) => (
              <div key={p.title} className="border-t-2 border-foreground pt-5">
                <dt className="font-heading text-xl text-foreground">{p.title}</dt>
                <dd className="mt-2 max-w-md text-[15px] leading-relaxed text-muted-foreground">{p.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-t border-border">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:px-8 lg:grid-cols-[20rem_1fr] lg:gap-16">
          <div>
            <h2 className="font-heading text-3xl text-foreground">How it&apos;s built</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
              Trust comes from what&apos;s checked, so here is what we check.
            </p>
          </div>
          <dl className="divide-y divide-border border-y border-border">
            {practices.map((p) => (
              <div key={p.title} className="grid gap-2 py-6 md:grid-cols-[16rem_1fr] md:gap-8">
                <dt className="text-[17px] font-semibold text-foreground">{p.title}</dt>
                <dd className="text-[15px] leading-relaxed text-muted-foreground">{p.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-5 py-16 md:flex-row md:items-center md:justify-between md:px-8">
          <h2 className="font-heading text-3xl text-foreground">Questions about Handly?</h2>
          <ButtonLink href="/contact" variant="secondary" size="lg" className="h-12 px-6">
            Send us a message
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
