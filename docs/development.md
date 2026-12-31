# Development

Notes for working on Handly's code. What the app does is in the
[README](../README.md); production is in [go-live.md](go-live.md).

## Local setup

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

## Commands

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

## Code layout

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
