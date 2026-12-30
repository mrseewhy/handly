import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/marketing/legal-page";
import { LEGAL_UPDATED } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms · Handly",
  description: "The terms for using Handly, for companies that run a workspace and people who open tickets.",
};

const sections: LegalSection[] = [
  {
    title: "Agreeing to these terms",
    body: [
      "By creating a workspace or an account on Handly, you agree to these terms and to our privacy policy. If you create a workspace for a company, you confirm that you're allowed to agree for it.",
    ],
  },
  {
    title: "Your account and workspace",
    body: [
      [
        "Use accurate details and keep your password to yourself.",
        "A workspace's owner is responsible for who is invited to it and what they do there.",
        "Tell us quickly if you think someone else has used your account.",
      ],
    ],
  },
  {
    title: "Your content",
    body: [
      "What you put into Handly stays yours. You let us store, process and show it only as needed to run the service for you.",
      "If you run a workspace, you're responsible for having the right to collect your customers' information, and for telling them how you use it.",
    ],
  },
  {
    title: "What isn't allowed",
    body: [
      [
        "Breaking the law, or other people's rights.",
        "Sending spam, malware or phishing, or pretending to be someone else.",
        "Trying to reach another workspace's data, or testing security without our written permission.",
        "Overloading the service, or getting around its limits.",
      ],
    ],
  },
  {
    title: "AI suggestions",
    body: [
      "AI suggestions and drafts can be wrong. Your team decides what to use, and is responsible for every reply it sends.",
    ],
  },
  {
    title: "Price",
    body: [
      "Handly is free today. If we add paid plans, we'll tell you before anything costs money, and you won't be charged without choosing a plan.",
    ],
  },
  {
    title: "Suspending and ending",
    body: [
      "You can stop using Handly at any time, and a workspace's owner can ask us to delete the workspace. We may suspend a workspace that breaks these terms or puts others at risk. Where we reasonably can, we'll say why and give a chance to fix it.",
    ],
  },
  {
    title: "The service",
    body: [
      "We work to keep Handly available and secure, but we provide it as it is, without a guarantee that it will never be interrupted or have errors. Features can change.",
      "As far as the law allows, we aren't liable for indirect losses, or for lost profit or data, from using Handly. Nothing in these terms limits liability that can't legally be limited.",
    ],
  },
  {
    title: "Changes",
    body: [
      "When these terms change, we update this page and the date at the top. If a change matters to how you use Handly, we'll tell workspace owners before it applies.",
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      intro="The rules for using Handly, whether you run a workspace or open tickets in one."
      updated={LEGAL_UPDATED}
      sections={sections}
    />
  );
}
