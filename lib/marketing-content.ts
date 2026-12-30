/**
 * Static marketing copy. Not part of the database: these are fixed product
 * pages whose content is edited with code, not by users.
 *
 * Every claim here describes something the app does today. When a feature
 * ships or changes, update this file in the same change.
 */

/** One ticket's life, in order. Rendered as a numbered sequence. */
export const ticketJourney = [
  {
    who: "Customer",
    title: "Opens a ticket",
    body: "On your workspace, with a subject, a category and files up to 10 MB. They confirm their email first, so every ticket has a real address behind it.",
  },
  {
    who: "AI",
    title: "Suggests triage",
    body: "A category, a priority and a one-line summary appear for your team in the background. Security, outage, data-loss and legal language always raises the priority.",
  },
  {
    who: "Agent",
    title: "Replies",
    body: "Writes from scratch or asks for a draft grounded in your resolved tickets. Internal notes stay with your team, and customers never see them.",
  },
  {
    who: "Your team",
    title: "Resolves on time",
    body: "SLA timers run from the moment the ticket opens: 4 hours for urgent, 8 for high, 24 for medium and 72 for low.",
  },
];

/** What the AI is allowed to do, and what it never does. */
export const aiDoes = [
  "Suggests a category, priority and summary for every new ticket",
  "Drafts a reply from up to three similar tickets your team resolved",
  "Flags refunds, credits and deadlines for an agent to check",
  "Tells the agent which past tickets a draft was based on",
];

export const aiNever = [
  "Changes a ticket or sends a message without an agent",
  "Reads another workspace's tickets, or your internal notes",
  "Sees names, emails, phone or card numbers from past tickets",
  "Goes past the daily allowance set for your workspace",
];

/** The workspace spec sheet on the home and features pages. */
export const workspaceSpec = [
  {
    term: "Address",
    detail: "Your own subdomain from the first minute, like acme.handly.com.ng. Add your own domain, like support.acme.com, whenever you're ready.",
  },
  {
    term: "Team",
    detail: "Invite people by email as owners, admins or agents. Owners and admins manage people and settings; agents work the queue.",
  },
  {
    term: "Customers",
    detail: "Sign up on your workspace, confirm their email, then open and follow their tickets. They never see another company's desk.",
  },
  {
    term: "Queues",
    detail: "Unanswered, answered and all tickets, with search, assignment, status, priority and SLA time on every row.",
  },
  {
    term: "Record",
    detail: "An activity log of who changed what, and notifications when a ticket you care about moves.",
  },
  {
    term: "Protection",
    detail: "Every query is filtered by workspace. Sign-up is checked for bots, and password resets and invitations arrive by email.",
  },
];

export const marketingFaq = [
  {
    question: "Do we have to pay?",
    answer:
      "Not yet. Payments aren't set up, so every workspace is on the Free plan with every feature Handly has today.",
  },
  {
    question: "What does my team get when we sign up?",
    answer:
      "A workspace at its own subdomain, with you as the owner. Invite your team, share the address with customers, and tickets start arriving.",
  },
  {
    question: "Can we use our own domain?",
    answer:
      "Yes. Owners and admins add a domain like support.yourcompany.com and point a CNAME record at Handly. The subdomain keeps working too.",
  },
  {
    question: "Do we have to use the AI features?",
    answer:
      "No. Owners and admins can switch them off for the whole workspace, and Handly works fully without them. When they're on, every suggestion and draft waits for an agent to apply, edit or dismiss it.",
  },
  {
    question: "Is our support history used for other companies?",
    answer:
      "Never. Reply drafts only draw on resolved tickets from your own workspace, with names and contact details removed first. Internal notes are never used.",
  },
  {
    question: "Who counts as a seat?",
    answer:
      "Once paid plans open: owners, admins and agents, the people who reply to tickets. Customers who open tickets are always free.",
  },
  {
    question: "Can I move ownership to someone else?",
    answer:
      "Yes. The owner can hand the workspace to another admin from the team page, and stays on as an admin.",
  },
];

export type Currency = "USD" | "NGN";

export const currencies: Array<{ code: Currency; label: string }> = [
  { code: "USD", label: "US dollar" },
  { code: "NGN", label: "Naira" },
];

/**
 * There is no payment gateway yet, so every workspace is on Free and has
 * everything Handly does today. Paid plans are shown so people can see
 * what's coming, but choosing one only explains that Free is available.
 * When payments ship, flip `available` and wire the CTA to checkout.
 *
 * Naira prices are set here, not converted at runtime, so they stay round.
 */
export const pricingPlans: Array<{
  name: string;
  price: Record<Currency, string>;
  period: string;
  description: string;
  cta: string;
  available: boolean;
  features: string[];
}> = [
  {
    name: "Free",
    price: { USD: "$0", NGN: "₦0" },
    period: "for your whole team",
    description: "Everything Handly does today, while payments are being set up.",
    cta: "Create a free workspace",
    available: true,
    features: [
      "Your own subdomain and custom domain",
      "Unlimited customers and tickets",
      "SLA timers, priorities and categories",
      "Internal notes and attachments",
      "Owner, admin and agent roles",
      "AI triage and reply drafts, within a daily allowance",
      "Activity log and notifications",
    ],
  },
  {
    name: "Starter",
    price: { USD: "$9", NGN: "₦15,000" },
    period: "per seat, monthly",
    description: "A shared help desk for a small team.",
    cta: "Choose Starter",
    available: false,
    features: [
      "Your own subdomain",
      "Unlimited customers and tickets",
      "SLA timers, priorities and categories",
      "Internal notes and attachments",
      "Owner, admin and agent roles",
      "Activity log and notifications",
    ],
  },
  {
    name: "Team",
    price: { USD: "$24", NGN: "₦38,000" },
    period: "per seat, monthly",
    description: "For teams that want AI help and their own domain.",
    cta: "Choose Team",
    available: false,
    features: [
      "Everything in Starter",
      "AI triage on every new ticket",
      "AI reply drafts from your resolved tickets",
      "Your own domain, like support.acme.com",
      "Daily AI allowance per workspace",
    ],
  },
  {
    name: "Custom",
    price: { USD: "Let's talk", NGN: "Let's talk" },
    period: "",
    description: "For larger teams with a higher ticket volume.",
    cta: "Ask about Custom",
    available: false,
    features: ["Everything in Team", "A higher daily AI allowance"],
  },
];
