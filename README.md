# Handly

[![CI](https://github.com/mrseewhy/handly/actions/workflows/ci.yml/badge.svg)](https://github.com/mrseewhy/handly/actions/workflows/ci.yml)

A multi-tenant customer support desk, live at [handly.com.ng](https://handly.com.ng).
Each company gets a workspace at its own address, where customers open tickets
and staff work a queue with assignment, SLA tracking, internal notes,
attachments, in-app and email notifications and an activity log. Optional AI
(Gemini) suggests triage and drafts replies for an agent to review; it never
changes a ticket on its own, and each workspace can switch it off.

## Stack

- Next.js 16 (App Router, server actions, `proxy.ts`) and React 19
- Postgres via Drizzle ORM; attachments stored as `bytea`
- Better Auth (email + password), one instance per workspace
- Resend for email, Cloudflare Turnstile on sign-up
- Tailwind CSS 4
- Hosted on Vercel, with Neon Postgres and Cloudflare DNS

## Getting started

```bash
cp .env.example .env      # set DATABASE_URL and BETTER_AUTH_SECRET
npm install
npm run db:migrate        # apply drizzle/ migrations
npm run db:seed           # demo users and tickets
npm run dev               # http://localhost:3000
```

Handly is multi-tenant: the root domain serves marketing and organisation
sign-up (`/register`), and each organisation has its own subdomain. Locally that is `http://acme.localhost:3000` (browsers
resolve `*.localhost` without a hosts-file change). The seed creates two
workspaces, `acme` and `globex`, each with an owner, an agent and customers, and
prints their sign-ins; `http://initech.localhost:3000` shows a suspended
workspace. Roles are owner, admin, agent and customer (`lib/roles.ts`).

Emails (ticket updates, invitations, password resets, email confirmations) are
not sent anywhere locally: read them at `http://localhost:3000/dev/mail`. Customers
confirm their email before they can open tickets.

Production runs on Vercel: [`docs/go-live.md`](docs/go-live.md) covers the
domain, database, environment variables, Turnstile, email, verification and
known limits. To run Handly on your own server instead, see
[`docs/deploy-quickstart.md`](docs/deploy-quickstart.md) and
[`docs/deploy.md`](docs/deploy.md).

Owners and admins can add a custom domain (e.g. `support.acme.com`) under
Custom domain in the staff area; locally, try `desk.acmecorp.localhost`, which
browsers resolve to this machine.

The platform console is at `http://localhost:3000/admin/platform`. Its staff
are admins, who also manage staff and delete organisations, and managers, who
suspend and restore organisations and handle contact messages. The seed creates `platform@handly.app` (admin) and
`manager@handly.app` (manager). Create the first real admin with
`npm run platform:create-admin -- --email you@example.com --name "Your Name"`;
after that, admins invite everyone else from the console's Staff page.
`npm run db:seed` resets every account, platform staff included. See [docs/multi-tenancy.md](docs/multi-tenancy.md).

`GEMINI_API_KEY` is optional; without it the AI features are off. With it, owners
and admins can still switch AI off for their workspace at `/admin/ai`.

`drizzle/0000_baseline.sql` replaced the pre-multi-tenancy migrations, so it
only applies to an empty database. A database created before it must be reset
(drop the `public`, `auth` and `drizzle` schemas), then migrated and seeded.

## Layout

```
proxy.ts          host routing: root domain as is, <slug>.<root> rewritten to /t/<slug>
app/              routes: (root) marketing, sign-up, workspace finder, platform console;
                  t/[tenant]: auth, (dashboard) customers, (admin) staff; api: auth, attachments, health, cron
components/       UI
lib/data/dal/     reads; every function checks the session and role (requireActor / requireStaff / requirePeopleManager)
lib/data/actions/ server actions (writes)
lib/ai/           triage + reply drafts: prompts, schemas, guardrails, Gemini client
lib/auth/         Better Auth per workspace, the scoped adapter, the HTTP allowlist
lib/email/        senders (outbox, resend, log) and templates
lib/domains/      custom domains
lib/db/           Drizzle schema and client
drizzle/          SQL migrations
evaluation/       offline AI evaluation (recorded model answers)
tests/, e2e/      unit, database and Playwright tests
```

`proxy.ts` only checks that a session cookie exists; real authorization always
happens in the DAL.

## Scripts

| Command | |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck`, `npm run lint` | static checks |
| `npm test` | unit tests (no database) |
| `npm run test:db` | database integration tests (rolled back) |
| `npm run test:e2e` | Playwright, against a throwaway `<db>_e2e` database |
| `npm run eval:replay` | score recorded AI answers offline |
| `npm run db:generate` / `db:migrate` / `db:studio` | Drizzle |
| `npm run db:seed` | reset to demo data (never in production) |
| `npm run platform:create-admin` | create the first platform admin |
| `npm run vercel-build` | what Vercel runs: production migrations, then the build |

## Docs

| | |
|---|---|
| [docs/go-live.md](docs/go-live.md) | production on Vercel, and its known limits |
| [docs/deploy-quickstart.md](docs/deploy-quickstart.md), [docs/deploy.md](docs/deploy.md) | running it on your own server |
| [docs/multi-tenancy.md](docs/multi-tenancy.md) | how workspaces, auth, roles and domains work, and why |
| [docs/ai.md](docs/ai.md), [evaluation/README.md](evaluation/README.md) | AI features and how they are evaluated |
| [docs/testing.md](docs/testing.md) | tests and CI |
| [docs/project-review.md](docs/project-review.md) | the December 2026 review, with what is fixed and what is open |
| [designsystem.md](designsystem.md), [design/](design) | design system, open UI test and performance work |
