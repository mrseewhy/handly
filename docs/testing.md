# Testing

Four layers. Each catches a class of bug the others cannot.

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | Unit tests (about a second) | nothing |
| `npm run test:db` | Database integration tests | `DATABASE_URL` |
| `npm run test:e2e` | Browser end-to-end tests (~8 min) | `DATABASE_URL` + Chromium |
| `npm run typecheck` | `tsc` over app and tests | nothing |
| `npm run eval:replay` | AI evaluation on recorded responses (see `evaluation/README.md`) | nothing |

## 1. Unit tests — `npm test`

Pure logic, no database, no session.

| File | Covers |
|---|---|
| `tests/pagination.test.ts` | `parsePage` clamps junk/negative/huge page numbers; `makePage` totals and next/prev flags |
| `tests/attachments.test.ts` | `validateAttachment` rejects empty, oversized, disallowed types, bad names; `validateAttachmentSet` enforces file count and combined size |
| `tests/ticket-rules.test.ts` | SLA deadline follows priority; `resolvedAt` is stamped, kept or cleared correctly on every status move |
| `tests/safe-redirect.test.ts` | Post-sign-in `next` stays on our origin (`//`, `/\`, control characters rejected) |
| `tests/tenant-host.test.ts` | Host → root / www / tenant / invalid; subdomain rules and reserved names; origins; `ROOT_DOMAIN` required in production |
| `tests/ai-usage.test.ts` | `AI_DAILY_LIMIT` parsing and the UTC day boundary |
| `tests/turnstile.test.ts` | Turnstile verification against a fake siteverify: token checks, wrong action or host refused, fails closed, test keys outside production only, config fallbacks |
| `tests/env-check.test.ts` | Production configuration check: complete config passes, each missing or unsafe setting is named |
| `tests/email.test.ts` | Invitation, reset, confirmation and ticket emails (content, links, HTML escaping); which sender is used; the log sender never prints a body; Resend retries without sending twice |
| `tests/auth-allowlist.test.ts` | Only emailed links and the handoff are served under `/api/auth`; endpoints wrapped by server actions, other methods and look-alike paths are refused |
| `tests/direct-url.test.ts` | Migrations get a direct database URL: Neon's pooler suffix removed, `DATABASE_URL_UNPOOLED` preferred |
| `tests/format.test.ts` | Relative times, SLA time left, day groups, SLA percentage |
| `tests/ai-state.test.ts` | AI is on only when the server has a key and the workspace allows it |
| `tests/ai-prompts.test.ts` | Prompts name the workspace, sign drafts as its team, and a workspace name cannot break out of its sentence |
| `tests/onboarding.test.ts` | Sign-up validation and subdomain suggestions; invitation rules, token hashing and expiry; handoff token format and URL |
| `tests/platform-rules.test.ts` | Suspension reasons; deletion needs a suspended organisation and the subdomain typed; platform roles; staff invites; no self-changes and always one active admin; the console's paths and the old `/platform` redirect |
| `tests/domains.test.ts` | Custom domain validation (subdomains only, not under Handly's domain), CNAME verification with a fake resolver, the CNAME target and dev ports |
| `tests/roles.test.ts` | Unknown roles fall back to customer; staff and people-manager permissions; landing pages; labels |
| `tests/scoped-adapter.test.ts` | Every `user` query gets the workspace condition, OR clauses stay inside it, new users land in it, joined sessions from other workspaces are dropped, transactions are scoped |
| `tests/ai-guardrails.test.ts` | Priority floors only raise, redaction (names, emails, phones, Luhn cards), draft leak blocking, schema rejection, injected-model pipeline |
| `tests/ai-scoring.test.ts` | The evaluation scorer itself: tolerances, floors, whole-word name matching, promise detection |

These import `lib/attachments-config.ts` rather than the DAL, because the DAL is
`server-only` and needs a live session. That is why `validateAttachment` lives
in the config module: it is the server's enforcement point *and* unit-testable.

## 2. Database integration tests — `npm run test:db`

Lives in `tests/integration/` so `npm test` never touches a database.

Runs against the real `DATABASE_URL` inside a transaction that is **rolled back**,
so it is safe against the demo database. Skips cleanly if `DATABASE_URL` is unset.

It creates two throwaway workspaces of its own, so it does not depend on the seed.
`tests/integration/auth.test.ts` runs real Better Auth instances on the scoped
adapter: one email signing up in two workspaces, passwords and sessions that do
not cross over, reset links and tokens that stay in their workspace, and the
handoff endpoint (signs in once, refuses expired tokens and other workspaces' users,
is not served on the root domain), and platform staff kept apart from workspaces.
`tests/integration/domains.test.ts` covers custom domain storage (one per
workspace, one workspace per hostname, check transitions, removal).
`tests/integration/ai-isolation.test.ts` runs the real similar-ticket search for
reply drafts across two workspaces with colliding ticket ids; `ai-usage.test.ts`
checks the per-workspace daily allowance.
`production.test.ts` covers the shared rate limiter and the daily maintenance job
(domain re-checks with a fake resolver, clean-up of expired rows).
`database.test.ts` covers the rest of the list below.

Protects: ticket numbers starting at HND-1 per workspace and never repeating;
composite foreign keys refusing cross-workspace assignees, creators, replies,
notifications and attachments; deleting a workspace deletes everything it owns;
the same email allowed in two workspaces but not twice in one (platform staff
included); tickets kept, with `organization_id`, when an account is deleted;
internal-note visibility; bytea round-trip; cascade delete; stale-alert clearing;
notification ownership; contact message lifecycle.

## 3. End-to-end tests — `npm run test:e2e`

Real Chromium driving the real app. This is the only layer that exercises server
actions, because they need a browser.

```
e2e/auth.spec.ts         sign-in, redirects, role gating, sign-out
e2e/tickets.spec.ts      create → reply → internal note → status change
e2e/attachments.spec.ts  upload, download, size limit, internal-note isolation
e2e/account.spec.ts      notifications, contact inbox, profile, password, deletion
e2e/console.spec.ts      no console errors, no nested anchors
e2e/tenancy.spec.ts      workspace finder, subdomain routing, suspended workspace, host-only session
e2e/workspace-accounts.spec.ts  one email in two workspaces, no cross-workspace sign-in, suspension ends sessions
e2e/isolation.spec.ts    Acme cannot see Globex's tickets, people, activity or attachments (and vice versa), even where ids collide
e2e/roles.spec.ts        agents cannot manage people or see workspace activity; owner filters workspace activity by person, My activity is only their own; owner row is fixed; customer → agent → admin → removed; owner cannot delete their account
e2e/onboarding.spec.ts   register an organisation and land signed in; taken/reserved subdomains; invitations (new and existing accounts, single use, not valid in another workspace); ownership transfer
e2e/platform.spec.ts     console access (anonymous, the old /platform redirect, workspace accounts, platform staff on a workspace); organisations list; suspend → restore → delete with the slug held; contact messages; managers can't reach Staff or Platform activity and have My activity; an admin invites a manager who sets a password, signs in, and is signed out when suspended
e2e/bot-protection.spec.ts  both sign-up forms carry a Turnstile token before they can be submitted (test keys)
e2e/email.spec.ts        customers confirm their email before opening tickets; resend; emailed invitations; emailed password resets
e2e/ticket-updates.spec.ts  ticket emails to the customer and to staff; a reply sent during a status change does not undo it
e2e/site-pages.spec.ts   privacy and terms links; 404 pages; robots.txt and sitemap; only owners and admins reach the AI setting
e2e/custom-domains.spec.ts  add → verify → served and signed in on the custom domain → subdomain redirects → remove and fall back; hostname taken by another workspace; agents cannot manage it
```

Tests run in the seeded `acme` workspace (`baseURL` is `http://acme.localhost:3300`);
root-domain pages use `ROOT_URL` from `e2e/helpers.ts`. Stop any `npm run dev`
first: Next refuses a second dev server in the same folder.

### It uses its own database

`e2e/global-setup.ts` derives `<db>_e2e` from `DATABASE_URL`, drops and recreates
it, runs the real migrations, then the real seed. The demo database is never
touched. Override with `E2E_DATABASE_URL` if your provider forbids `CREATE DATABASE`.

### Wait for hydration before typing

React ignores input typed into a server-rendered form before it hydrates, and
under load that window is long. `components/hydration-marker.tsx` sets
`<html data-hydrated="true">` once React runs; use `gotoReady(page, url)` (or
`waitForHydration(page)`) from `e2e/helpers.ts` before filling any form.

### Before adding tests

- **`DISABLE_RATE_LIMIT=1` is set for the suite.** Tests sign in many times from
  one IP; the limiter is correct but would fail the run for the wrong reason.
  Never set this in production.
- **Give multi-step tests an explicit budget** (`test.setTimeout(...)`). The dev
  server cold-compiles each route, so a test that signs in twice and navigates
  twice can legitimately exceed the 90 s default.
- **Test isolation matters.** Rotating a seeded user's password or renaming them
  breaks every later test that signs in as that user. Tests that mutate identity
  sign up their own throwaway account.

## 4. Manual checks still worth running

```bash
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" acme.localhost:3000/admin   # anon -> 307 /sign-in
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/t/acme/sign-in              # tenant route by path -> 404
```

## What is still not covered

- **Real email, Turnstile and AI calls** are not exercised in CI: email goes to
  the outbox (read through `/api/dev/emails`, see below), Turnstile uses Cloudflare's always-pass test keys, and AI is off
  without `GEMINI_API_KEY`.
- **No visual regression testing.** Layout changes are not pixel-checked.
- **Accessibility scans and component tests**: see [`design/test-plan.md`](../design/test-plan.md).

## Emails in development and tests

With `EMAIL_DRIVER` unset outside production, emails go to an in-memory outbox:
open `http://localhost:3000/dev/mail` to read ticket updates, invitations,
password resets and email confirmations, with working links. The e2e suite reads the same outbox
through `GET /api/dev/emails?to=<address>` (`e2e/email.spec.ts`). Both are
404 in production. Reset tokens are single-use and expire after one hour;
confirmation links after 24 hours.

## CI

`.github/workflows/ci.yml` runs on every pull request and every push to `main`,
with no secrets:

| Job | What it runs |
| --- | --- |
| Types, lint, unit tests, build | `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` with `DATABASE_URL` and `BETTER_AUTH_SECRET` empty |
| Database integration tests | migrations on an empty Postgres 18, a check that the migrations match `lib/db/schema.ts`, then `npm run test:db` |
| End-to-end tests | the full Playwright suite against a Postgres 18 service; on failure the report and traces are uploaded as the `playwright-report` artifact |

The Postgres service has no TLS, so its URL carries `sslmode=disable`;
`sslFor()` (`lib/db/ssl.ts`) honours that everywhere the app, scripts and tests connect.
To reproduce CI locally, point `DATABASE_URL` at any plain Postgres with
`?sslmode=disable` and run the same commands.

