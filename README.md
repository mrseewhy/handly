# Handly

[![CI](https://github.com/mrseewhy/handly/actions/workflows/ci.yml/badge.svg)](https://github.com/mrseewhy/handly/actions/workflows/ci.yml)

Handly is a help desk for companies. Each company gets a workspace at its own
address, where customers open tickets and the team answers them on time.

**Live at [handly.com.ng](https://handly.com.ng)** ·
[Features](https://handly.com.ng/features) ·
[Pricing](https://handly.com.ng/pricing) ·
[Create a workspace](https://handly.com.ng/register)

## What it does

- **A workspace per company**, at `company.handly.com.ng` or on the company's own
  domain. Accounts, tickets and files are kept apart in every query, and the
  database itself refuses references between workspaces.
- **Tickets** with priorities, categories, assignment, attachments, internal
  notes and SLA timers.
- **Email and in-app notifications** for new tickets, replies, assignments and
  resolved tickets.
- **AI that only suggests** (Google Gemini): triage for new tickets, and reply
  drafts based on the workspace's own resolved tickets. An agent approves
  everything, and each workspace can switch it off.
- **Roles**: owner, admin, agent and customer. Staff join by invitation;
  customers sign up and confirm their email.
- **An activity log** of who changed what.
- **A platform console** where Handly's own staff manage organisations and
  contact messages. It cannot open a workspace's tickets.

## How it runs

| | |
|---|---|
| App | Next.js 16 (App Router, server actions) and React 19, on Vercel |
| Database | Postgres on Neon, through Drizzle ORM; also stores attachments |
| Sign-in | Better Auth (email and password), one instance per workspace |
| Email | Resend |
| Bot protection | Cloudflare Turnstile on sign-up |
| Styling | Tailwind CSS 4 |

Every pull request runs type checks, lint, unit tests, a build, database tests
and browser tests. Merging to `main` deploys to production, and migrations run
as part of that deploy. A daily job re-checks custom domains and clears expired
data, and `/api/health` reports whether the database and configuration are sound.

Setup, environment variables and known limits are in
[docs/go-live.md](docs/go-live.md).

## Documentation

| | |
|---|---|
| [Production](docs/go-live.md) | the live deployment: domain, database, email, checks, known limits |
| [Self-hosting](docs/deploy-quickstart.md) | running Handly on your own server ([detailed guide](docs/deploy.md)) |
| [Architecture](docs/multi-tenancy.md) | workspaces, sign-in, roles, custom domains, and the reasons behind them |
| [AI](docs/ai.md) | triage, drafts, privacy rules and limits ([evaluation](evaluation/README.md)) |
| [Testing](docs/testing.md) | the test layers and CI |
| [Project review](docs/project-review.md) | known gaps: what is fixed and what is open |
| [Design system](designsystem.md) | colour, type, components and tone ([open UI work](design)) |

## Development

You need Node.js 22 and a Postgres 15+ database used only for development.

```bash
cp .env.example .env      # set DATABASE_URL and BETTER_AUTH_SECRET
npm install
npm run db:migrate
npm run db:seed           # development only: replaces all data with sample data
npm run dev
```

> **Never run `db:seed` against production.** It deletes every account and
> organisation, platform staff included.

| Address | What it is |
|---|---|
| `http://localhost:3000` | main site and organisation sign-up |
| `http://acme.localhost:3000` | a sample workspace (`globex` is another) |
| `http://localhost:3000/admin/platform` | platform console |
| `http://localhost:3000/dev/mail` | every email the app would have sent |

Browsers resolve `*.localhost` by themselves, and the seed prints the sign-ins.
Set `GEMINI_API_KEY` to work on the AI features; everything else runs without it.

### Commands

| Command | |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck`, `npm run lint` | static checks |
| `npm test` | unit tests (no database) |
| `npm run test:db` | database tests (rolled back) |
| `npm run test:e2e` | browser tests, on a throwaway `<db>_e2e` database |
| `npm run eval:replay` | score recorded AI answers offline |
| `npm run db:generate` / `db:migrate` / `db:studio` | Drizzle |
| `npm run platform:create-admin` | create the first platform admin |
| `npm run vercel-build` | what Vercel runs: production migrations, then the build |

### Code layout

```
proxy.ts          host routing: the main site as is, <slug>.<root> rewritten to /t/<slug>
app/(root)/       main site, organisation sign-up, workspace finder, platform console
app/t/[tenant]/   a workspace: sign-in, (dashboard) for customers, (admin) for staff
app/api/          auth links, attachments, health check, daily job
components/       UI
lib/data/dal/     reads; checks the session and role
lib/data/actions/ writes (server actions); checks the session and role
lib/auth/         sign-in per workspace
lib/ai/           triage and reply drafts
lib/email/        senders and templates
lib/domains/      custom domains
lib/db/, drizzle/ schema, client and migrations
evaluation/       offline AI evaluation
tests/, e2e/      unit, database and browser tests
```

`proxy.ts` only checks that a session cookie exists. Real authorization always
happens in `lib/data`.
