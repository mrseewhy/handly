# Handly

A customer support desk. Customers open tickets and reply; admins work a queue
with assignment, SLA tracking, internal notes, attachments, notifications, an
audit log and a contact-form inbox. Optional AI (Gemini) suggests triage and
drafts replies for an agent to review; it never changes a ticket on its own.

## Stack

- Next.js 16 (App Router, server actions, `proxy.ts`) and React 19
- Postgres via Drizzle ORM; attachments stored as `bytea`
- Better Auth (email + password, admin plugin)
- Tailwind CSS 4

## Getting started

```bash
cp .env.example .env      # set DATABASE_URL and BETTER_AUTH_SECRET
npm install
npm run db:migrate        # apply drizzle/ migrations
npm run db:seed           # demo users and tickets
npm run dev               # http://localhost:3000
```

`GEMINI_API_KEY` is optional; without it the AI features are off.

## Layout

```
app/              routes: (public) marketing + auth, (dashboard) customers, (admin) agents
components/       UI
lib/data/dal/     reads; every function checks the session (requireActor / requireAdmin)
lib/data/actions/ server actions (writes)
lib/ai/           triage + reply drafts: prompts, schemas, guardrails, Gemini client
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

See [docs/testing.md](docs/testing.md) and [docs/ai.md](docs/ai.md).
