import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/marketing/legal-page";
import { LEGAL_UPDATED } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy · Handly",
  description: "What Handly stores, why, who processes it, and how to have it corrected or deleted.",
};

/**
 * Every statement here describes what the app does. When storage, a provider
 * or a retention period changes, update this page in the same change.
 */
const sections: LegalSection[] = [
  {
    title: "Who is responsible for your data",
    body: [
      "Companies use Handly to run their help desk. When you open a ticket with a company, that company decides what your ticket is used for, and Handly stores and processes it on the company's behalf. Ask the company first about anything in your tickets.",
      "Handly is responsible for the data of the people who sign up to run a workspace, and for messages sent through this website.",
    ],
  },
  {
    title: "What we store",
    body: [
      [
        "Your account: name, email address and role. Passwords are stored only as a hash, so we can't read them.",
        "Tickets: subjects, descriptions, replies, internal notes and attached files.",
        "Activity: who changed what in a workspace, and notifications about tickets.",
        "Sign-in sessions: the IP address and browser of each session, to keep accounts secure. IP addresses are also used for a short time to limit repeated requests.",
        "Contact messages: your name, email address, topic and message.",
      ],
      "We don't store card or bank details. Handly doesn't take payments yet.",
    ],
  },
  {
    title: "What we use it for",
    body: [
      "To run the help desk: showing tickets to the right people, sending the emails described below, keeping accounts secure and answering you. We don't sell personal data and we don't use it for advertising.",
      "We send emails to confirm an address, reset a password, invite a teammate, and tell people about tickets they opened or work on.",
    ],
  },
  {
    title: "AI features",
    body: [
      "When AI is on for a workspace, ticket text is sent to Google Gemini to suggest a category and priority, and to draft a reply when an agent asks for one. Drafts can also use up to three of that workspace's own resolved tickets, after an automatic step removes names, email addresses, phone numbers and card numbers. Internal notes are never sent.",
      "AI never replies to anyone by itself: an agent reads and sends every reply. A workspace's owner or admin can switch AI off, and then no ticket text is sent to Google.",
    ],
  },
  {
    title: "Who processes data for us",
    body: [
      [
        "Vercel: hosting.",
        "Neon: the database, including attached files.",
        "Cloudflare: domain name service, and the check that stops bots signing up.",
        "Resend: sending email.",
        "Google: the AI features, when they are on.",
      ],
      "These companies may process data in other countries than yours.",
    ],
  },
  {
    title: "Cookies",
    body: [
      "Handly sets the cookies needed to keep you signed in, and remembers your light or dark theme in your browser. The bot check on sign-up forms is run by Cloudflare, which may set its own. There are no advertising or analytics cookies.",
    ],
  },
  {
    title: "How long we keep it",
    body: [
      [
        "Tickets and accounts stay until they, or their workspace, are deleted.",
        "You can delete your own account in your settings once your tickets are closed. Your tickets, with the name and email address you used, stay with the company you wrote to as part of its support record.",
        "Deleting a workspace deletes its accounts, tickets and files. A record that the workspace existed is kept.",
        "Invitations that were never accepted are deleted 30 days after they expire.",
        "Database backups can hold deleted data for a limited time before they are overwritten.",
      ],
    ],
  },
  {
    title: "How we protect it",
    body: [
      "Connections are encrypted, each workspace's data is kept apart in every query, and access depends on a person's role. No system is perfectly secure, so if a breach affects your data we'll tell the people the law says we must.",
    ],
  },
  {
    title: "Your rights",
    body: [
      "Depending on where you live, you can ask to see, correct, export or delete your personal data, or object to how it's used. For tickets, ask the company you wrote to. For anything else, write to us. You can also complain to your data protection authority.",
    ],
  },
  {
    title: "Changes",
    body: ["When this policy changes, we update this page and the date at the top."],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      intro="What Handly stores, why, who else handles it, and what you can ask us to do with it."
      updated={LEGAL_UPDATED}
      sections={sections}
    />
  );
}
