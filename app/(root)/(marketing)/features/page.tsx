import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Features · Handly",
};

const chapters = [
  {
    id: "customers",
    title: "For your customers",
    intro: "A desk with your name on it, where every question gets a ticket number and an answer.",
    items: [
      {
        title: "Sign up on your workspace",
        body: "Customers create an account at your address and confirm their email before they open a ticket.",
      },
      {
        title: "Open a ticket with files",
        body: "A subject, a category, a description and up to five attachments of 10 MB each.",
      },
      {
        title: "Follow every reply",
        body: "Status on every ticket, a list of answered ones, and a notification when your team replies.",
      },
    ],
  },
  {
    id: "team",
    title: "For your team",
    intro: "Queues that show what needs an answer first, and the tools to give it.",
    items: [
      {
        title: "Queues",
        body: "Unanswered tickets get their own queue and a count in the sidebar. Answered and all tickets sit beside it, with search across them.",
      },
      {
        title: "SLA timers",
        body: "Every ticket gets a deadline from its priority: 4 hours for urgent, 8 for high, 24 for medium, 72 for low. Rows show when one is at risk or breached.",
      },
      {
        title: "Status, priority, category and assignment",
        body: "Set each from the ticket, and the deadline and queues update with it.",
      },
      {
        title: "Internal notes",
        body: "Notes and their attachments sit in the same thread as replies, and customers never see them.",
      },
      {
        title: "Roles and invitations",
        body: "Invite teammates by email as admins or agents. Owners and admins manage people; agents work the queue. The owner can hand the workspace to an admin.",
      },
      {
        title: "Activity log",
        body: "Who changed what on which ticket, in order.",
      },
    ],
  },
  {
    id: "ai",
    title: "AI that waits for you",
    intro: "Optional triage and reply drafts. Nothing they produce reaches a customer until an agent sends it.",
    items: [
      {
        title: "Triage in the background",
        body: "Each new ticket gets a suggested category, priority and one-line summary, with Apply and Dismiss buttons for the agent.",
      },
      {
        title: "Safety rules the model can't argue with",
        body: "Security incidents, outages, data loss and legal threats always raise the priority to at least high. The rules only raise, so a ticket can't talk its way down.",
      },
      {
        title: "Drafts from your own answers",
        body: "Draft with AI writes a reply from up to three similar tickets your team resolved, and shows which ones it used.",
      },
      {
        title: "Privacy before the model sees anything",
        body: "Only your workspace's tickets are searched. Internal notes are never used. Names, emails, phone and card numbers are removed, and a draft that mentions another customer is blocked.",
      },
      {
        title: "Checks on every draft",
        body: "Refunds, credits, guarantees and deadlines are flagged for the agent to check against your policy.",
      },
      {
        title: "A daily allowance",
        body: "Each workspace has a daily limit on AI calls, so usage stays predictable.",
      },
    ],
  },
  {
    id: "workspace",
    title: "Your workspace",
    intro: "Your own address, your own people, walled off from everyone else's.",
    items: [
      {
        title: "Your subdomain",
        body: "Pick it when you sign up, like acme.handly.com.ng. It's yours from the first minute.",
      },
      {
        title: "Your own domain",
        body: "Add support.yourcompany.com, point a CNAME record at Handly, and the domain is verified automatically once DNS is in place.",
      },
      {
        title: "Kept apart",
        body: "Every query is filtered by workspace, and accounts belong to one workspace. Tests check this on every change.",
      },
      {
        title: "Protected sign-up",
        body: "Workspace and customer sign-ups are checked for bots, and email addresses are confirmed by link.",
      },
    ],
  },
];

export default function FeaturesPage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pb-12 pt-14 md:px-8 lg:pt-20">
        <h1 className="font-display max-w-3xl text-5xl text-foreground md:text-6xl">
          How Handly works
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
          One workspace per company, with a side for customers, a side for your team, and AI that
          helps without taking over.
        </p>
        <nav aria-label="On this page" className="mt-10 flex flex-wrap gap-2">
          {chapters.map((c) => (
            <a
              key={c.id}
              href={`#${c.id}`}
              className="rounded-full border border-border-strong px-4 py-1.5 text-sm text-foreground hover:bg-surface"
            >
              {c.title}
            </a>
          ))}
        </nav>
      </section>

      {chapters.map((chapter) => (
        <section
          key={chapter.id}
          id={chapter.id}
          className="scroll-mt-20 border-t border-border even:bg-surface"
        >
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:px-8 lg:grid-cols-[20rem_1fr] lg:gap-16">
            <div className="lg:sticky lg:top-24 lg:self-start">
              <h2 className="font-heading text-3xl text-foreground">{chapter.title}</h2>
              <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{chapter.intro}</p>
            </div>
            <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {chapter.items.map((item) => (
                <div key={item.title} className="border-t border-border-strong pt-4">
                  <dt className="text-[17px] font-semibold text-foreground">{item.title}</dt>
                  <dd className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{item.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      ))}

      <section className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-5 py-16 md:flex-row md:items-center md:justify-between md:px-8">
          <h2 className="font-heading text-3xl text-foreground">Try it on your own tickets</h2>
          <ButtonLink href="/register" size="lg" className="h-12 px-6">
            Create workspace
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
