# Handly

**A help desk for your company, at its own address.** Customers open tickets,
your team answers them on time, and AI helps without ever replying on its own.

**[handly.com.ng](https://handly.com.ng)** ·
[Features](https://handly.com.ng/features) ·
[Pricing](https://handly.com.ng/pricing) ·
[Create a workspace](https://handly.com.ng/register)

## What Handly is for

Support requests get lost when they arrive through scattered emails and chats.
Handly gives a company one place for them: every request becomes a ticket with
an owner, a deadline and a full history, and the customer can always see where
it stands.

## How it works

1. **A company creates its workspace.** Signing up takes a company name and a
   subdomain, and the workspace is ready at once, for example at
   `acme.handly.com.ng`. The person who signs up is the owner.
2. **The owner invites the team.** Teammates get an email invitation to join as
   an admin or an agent.
3. **Customers sign up on the workspace.** They confirm their email address, then
   open tickets with a subject, a description, a category, a priority and files.
4. **The ticket reaches the team.** Staff are notified, the deadline starts
   counting, and AI suggests a category, a priority and a short summary.
5. **An agent replies.** They write the answer themselves or start from an AI
   draft. The customer is emailed the reply and can answer on the ticket.
6. **The ticket is resolved.** The customer is told, and if the problem isn't
   fixed, replying opens the ticket again.

## Who uses it

| Role | What they do |
|---|---|
| **Customer** | Opens tickets, replies, and follows their own tickets only |
| **Agent** | Works the queue: replies, internal notes, assignment, status and priority |
| **Admin** | Everything an agent does, and manages the team, customers, custom domain and AI setting |
| **Owner** | Everything an admin does, and can hand the workspace to another admin |

## Features

### Tickets
- Queues for unanswered, answered and all tickets.
- Six statuses: open, in progress, pending, on hold, resolved and closed.
- Internal notes that only staff can see.
- File attachments on tickets and replies.

### Deadlines
Each ticket has a deadline set by its priority, counted from when it was opened:

| Urgent | High | Medium | Low |
|---|---|---|---|
| 4 hours | 8 hours | 24 hours | 72 hours |

Tickets show the time left and stand out as the deadline gets close.

### Notifications
Customers are emailed when a ticket is received, answered, resolved or closed.
Staff are emailed about new tickets, customer replies and tickets assigned to
them. The same updates appear inside the app.

### AI that only suggests
- **Triage:** a category, a priority and a one-line summary for each new ticket.
  Signs of a security problem, an outage, data loss or a legal threat always
  raise the suggested priority.
- **Reply drafts:** based on similar tickets the same workspace has resolved, with
  names and contact details removed first.
- An agent accepts, edits or ignores every suggestion. AI never changes a ticket
  or sends a message.
- Owners and admins can switch AI off for the whole workspace.

### Your own address
Every workspace has a subdomain. A company can also use an address on its own
domain, such as `support.acme.com`.

### A record of what happened
Everyone can see their own activity. Owners and admins see everyone's in the
workspace.

## Privacy and security

- **Workspaces are kept apart.** One company never sees another's tickets, people
  or files, and AI drafts never draw on another company's tickets.
- **Accounts belong to one workspace.** The same email address can have separate
  accounts, with separate passwords, at two companies.
- **Sign-up is protected** from bots, and repeated attempts are limited.
- **Handly's own staff can't open a workspace's tickets.** They manage
  organisations and messages from the contact form in a separate console.

Read the [privacy policy](https://handly.com.ng/privacy) and
[terms](https://handly.com.ng/terms).

## Pricing

Every workspace is on the Free plan, with every feature Handly has today. Paid
plans are listed on the [pricing page](https://handly.com.ng/pricing) but aren't
open yet.

## Built with

Next.js, React, Tailwind CSS and Postgres, hosted on Vercel and Neon. Email is
sent with Resend, sign-up is protected by Cloudflare Turnstile, and the AI
features use Google Gemini.

How it is designed: [architecture](docs/multi-tenancy.md) ·
[AI](docs/ai.md) · [design system](designsystem.md) ·
[all technical docs](docs)
