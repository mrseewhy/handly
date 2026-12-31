# Handly — project review (19 Dec 2026)

> **This is a snapshot from 19 December 2026.** The findings below describe the
> code as it was then. The table is the current state; where the two disagree,
> the table is right.

## Status on 31 December 2026

| Finding | Now |
|---|---|
| 1.1 Vulnerable Next.js and better-auth | **Fixed:** Next 16.5.3, better-auth 1.7.31. Still open: no Dependabot or audit step in CI |
| 1.2 Auth endpoints bypass the app's guards | **Fixed:** `lib/auth/http-allowlist.ts` |
| 1.3 Database TLS not verified | **Fixed:** `lib/db/ssl.ts` |
| 1.4 Secrets in the logs | **Fixed:** the log sender never prints a body, and startup logs name missing configuration |
| 1.5 No security headers | **Fixed** in `next.config.ts`. Still open: a `script-src` policy, which needs nonces |
| 2.1 No ticket emails | **Fixed:** customers and staff are emailed after the change commits. Still open: preferences and unsubscribe, SLA warnings, a retrying outbox, inbound email |
| 2.2 In-memory rate limits | **Fixed:** counted in Postgres. Still open: `clientKey()` trusts the left-most `X-Forwarded-For` value, which is only safe where the host overwrites that header |
| 2.3 Platform console protection | **Partly:** only admins can delete organisations. Still open: two-factor sign-in, shorter staff sessions, soft delete, support tools |
| 2.4 Attachments in Postgres | **Open**, and more pressing: Vercel refuses request bodies over 4.5 MB by default, below the app's own 10 MB per file |
| 2.5 No error, 404 or loading pages | **Fixed:** error and 404 pages, and skeletons on the ticket lists (ticket pages can't have one: it would turn their 404 into a 200) |
| 2.6 Agent queue basics | **Open.** The lists have a search box and status chips, but both only look at the 20 tickets on the current page |
| 2.7 SLA model | **Open** |
| 3.1 Lost updates | **Fixed:** the ticket row is locked in replies and updates |
| 3.2 No cap on ticket size | **Fixed** in the forms and actions (200 and 10,000 characters). No database constraint |
| 3.3 One customer can use up the AI allowance | **Fixed:** 10 tickets an hour and 30 replies per 10 minutes per person |
| 3.5 Data never cleaned up | **Partly:** a daily job deletes expired counters, tokens and old invitations. Notifications, activity and contact messages are kept |
| 3.7 Connection budget | **Partly:** a pooled `DATABASE_URL` works, and migrations bypass the pooler. `max` is still 10 per instance |
| 3.4, 3.6, 3.8, 3.9, 3.10 | **Open.** For 3.9, startup logs and `/api/health` now report `DISABLE_RATE_LIMIT` in production |
| 4 Privacy, terms, AI opt-out | **Fixed:** `/privacy`, `/terms`, and an AI switch per workspace. The privacy page says names stay on tickets after an account is deleted |
| 4 Data export, billing, workspace self-service | **Open.** Every workspace is on the Free plan; the paid plans are shown but can't be chosen |
| 5 Operations | **Mostly:** `/api/health`, `vercel.json`, migrations on deploy, and the deploy guides exist. Still open: error tracking, a job runner |
| 6 Code quality | **Open** |
| 7 Stale docs and comments | **Fixed**, except the roadmap references in `lib/db/schema.ts` and a TLS comment in `lib/db/index.ts` |
| 8 Clean up | `.claude/` is ignored by git and ESLint. The rest is open |

---

## The review

Scope: the whole repository on `feat/people-search` at `69a7e43` (311 tracked
files, ~27k lines of TS/TSX). I read the routing, auth, tenancy, schema, every
server action and DAL module that writes or authorizes, the attachment and
email paths, the platform console, the AI pipeline, CI, and the docs. I also ran
the checks:

| Check | Result |
|---|---|
| `npm run typecheck` | passes |
| `npm test` | 158 / 158 pass |
| `npm run lint` | **fails locally** (718 errors), but every error is in `.claude/worktrees/…`, a copy of the repo. With that folder ignored, lint is clean. |
| `npm audit --omit=dev` | **8 vulnerabilities: 2 critical** (Next.js), 5 moderate (incl. better-auth's drizzle adapter), 1 low |
| `test:db`, `test:e2e` | not run (they need a database); CI runs them |

Not covered: accessibility, visual design and copy, and performance under load.

---

## 0. What is already good (keep it)

Worth saying first, because most of the code is careful and much better than
typical for a project this size:

- **Tenant isolation is defended in depth.** The host is the only source of the
  tenant (`proxy.ts`, `lib/data/dal/tenant.ts`). Every tenant table has
  composite `(organization_id, id)` foreign keys, so the database itself refuses
  cross-workspace references. Better Auth is wrapped by a scoped adapter
  (`lib/auth/scoped-adapter.ts`), and `getActor()` checks the org again.
- **Auth details are handled correctly.** Cookies are host-only. Handoff and invitation tokens are stored only as
  hashes and are single-use with short TTLs. `safeRedirectPath` covers open redirects. A role can't be
  set from the client (`input: false`). Suspending an account deletes its sessions.
- **Attachments are served safely**: `Content-Disposition: attachment` with
  `nosniff`, visibility checked again on download, and internal-note files hidden from customers.
- **The AI is designed responsibly.** It only suggests and never applies anything itself. Output is
  schema-validated, priority floors can only raise priority, PII is redacted, drafts that leak data are blocked,
  there is a per-workspace daily quota, and an offline eval harness has recorded cases (including
  prompt-injection cases).
- **CI is solid**: types, lint, unit tests, a build with no secrets, DB integration tests,
  a **migration-drift check**, and the full Playwright suite against Postgres 18.
- **Docs are better than most**: `docs/multi-tenancy.md`, `docs/testing.md`,
  `docs/ai.md`, and comments that explain *why*.

The findings below are the gaps that are left. They are ordered by severity.

---

## 1. Critical — fix before any real deployment

### 1.1 Next.js 16.3.8 has critical published advisories
`npm audit` reports for `next 16.0.0 – 16.4.4`:
unauthenticated RCE in the image optimizer with SVGs, unauthenticated RCE in
`use cache` returning typed arrays, a server-action DoS, and a cache info leak.
`better-auth 1.7.6` pulls a drizzle-adapter version with a rate-limit bypass
under concurrency (GHSA-44jh-23m7-hpcf).

**Do:** upgrade `next` + `eslint-config-next` to 16.5.x and `better-auth` to
1.7.31, run `npm audit fix`, then run the full suite. Add Dependabot or Renovate
and an `npm audit --omit=dev --audit-level=high` step to CI so this can't sit
unnoticed again.

### 1.2 Better Auth's HTTP API bypasses the app's own guards
`app/api/auth/[...all]/route.ts` mounts **all** of Better Auth's endpoints on
every workspace host. The app adds its rules in *server actions*. A client can
skip the action and POST straight to the endpoint:

| Endpoint | Guard in the server action | What a direct call skips |
|---|---|---|
| `POST /api/auth/sign-up/email` | Turnstile, name/email checks, 5/h per IP (`lib/data/actions/auth.ts:89`) | **all of them**: bots can sign up freely |
| `POST /api/auth/delete-user` | owner can't delete; customers with open tickets can't (`lib/data/actions/profile.ts:113-140`) | **an owner can delete themself and leave the workspace with no owner**; open-ticket rule bypassed |
| `POST /api/auth/sign-in/email` | 10 per 5 min per IP | the app limit (only Better Auth's in-memory default remains) |
| `POST /api/auth/request-password-reset`, `/send-verification-email` | 3 per 15 min | email-bombing arbitrary addresses through your sender |

`lib/auth/index.ts:139-141` says "our DAL guards it". That is true only for
the action, not for the endpoint. I confirmed `/delete-user` and `/sign-up/email` exist in the installed Better Auth version,
and the config sets no `disabledPaths`.

**Do:** set `disabledPaths` for every endpoint the app wraps (`/sign-up/email`,
`/sign-in/email`, `/delete-user`, `/request-password-reset`,
`/send-verification-email`, `/update-user`, `/change-email`, `/change-password`
unless a form uses them directly). Keep the GET callbacks (`/verify-email`,
`/reset-password/:token`, `/handoff`). Better still, move the rules *into* Better
Auth so they hold on every path: `databaseHooks.user.delete.before` for the
owner and open-ticket rules, and Better Auth's `captcha` plugin with Turnstile on
sign-up. Add an e2e test that POSTs to each endpoint directly and expects a
refusal.

### 1.3 Database TLS doesn't verify the server certificate
`lib/db/ssl.ts` returns `{ rejectUnauthorized: false }` for every non-local
connection. That still encrypts traffic but doesn't authenticate the server, so a
man-in-the-middle sees every query and password hash. The comment is also wrong:
Neon uses publicly trusted certificates, and Supabase publishes a CA bundle.

**Do:** verify by default (`ssl: true` or `{ ca }` from an env var). Allow
`sslmode=no-verify` only as an explicit opt-in.

### 1.4 In production, secrets go to the logs by default
`emailDriver()` falls back to `"log"` in production (`lib/email/send.ts:40-42`),
and that driver prints the **whole email body**. Password-reset links,
verification links, and staff and platform invitation links all end up in
the hosting provider's logs. Anyone with log access can take over accounts.

**Do:** in production with no provider configured, fail loudly (throw at first
send or at boot) and don't log the body. If a log driver is kept for staging,
redact URLs.

### 1.5 No security headers
There's no CSP, HSTS, `X-Frame-Options` / `frame-ancestors`,
`Referrer-Policy` or `Permissions-Policy` (nothing in `next.config.ts` or
`proxy.ts`). The workspace admin area and the **platform console can be framed**,
so they're open to clickjacking, for example a click on "Delete organisation" or "Make owner".

**Do:** add `headers()` in `next.config.ts`. At minimum:
`frame-ancestors 'none'`, HSTS with a long `max-age` (not on `localhost`),
`Referrer-Policy: strict-origin-when-cross-origin`, `nosniff` globally, and a
CSP. The inline theme script (`app/layout.tsx:43`) needs a nonce or hash.

---

## 2. High — real blind spots in the product and platform

### 2.1 Customers never get an email when someone answers them
The only emails are invitation, password reset and verification
(`lib/email/templates.ts`). Ticket events (agent reply, resolved, assigned,
customer replied) create **in-app notifications only** (`lib/data/dal/notify.ts`).
A customer who opens a ticket has to keep logging in to find out whether anyone
replied. For a help desk, that core loop is broken.

**Add:**
- Outbound emails: confirmation that a ticket was received; an agent replied (with the
  reply text and a link); resolved, with "reply to reopen". For staff: assigned to you, customer
  replied, and SLA at risk.
- Per-user notification preferences and an unsubscribe link.
- A queue/outbox table, so sends happen after commit and retry. Today a send
  inside a request fails silently.
- Later: **inbound email** (support@acme → ticket; replying to the email adds a
  reply). Most help desks are email-first. This is the biggest missing feature.

### 2.2 Security controls depend on in-memory state
The rate limiter (`lib/rate-limit.ts`), the domain routing cache, the auth instance cache,
the dev outbox and Better Auth's own rate limiter all live in process memory. On
Vercel or any multi-instance host, each instance keeps its own counters, so the effective limit is
"limit × number of instances", and a cold start resets it. The file itself says to swap
it out "before relying on it as a security control", and the sign-in and reset limits are
being relied on.

Also, `clientKey()` trusts the **leftmost** `X-Forwarded-For` value, which the
client controls unless the edge overwrites the header. Behind anything but
Vercel, one client can rotate fake IPs and get past every limit.

**Do:** use a shared store (Upstash Redis, or Postgres with an `UPSERT …
RETURNING` counter like `ai_usage` already does). Set Better Auth's `rateLimit:
{ storage: "database" | "secondary-storage" }`. Take the client IP from the
header your host guarantees, or the right-most trusted hop.

### 2.3 The platform console is the most powerful surface and the least protected
- **No MFA** for platform staff. Better Auth has a `twoFactor` plugin; require
  it for platform accounts, and offer it to workspace owners and admins.
- **Managers can permanently delete organisations.** `deleteOrganization` uses
  `requirePlatformStaff()`, not `requirePlatformAdmin()`
  (`lib/data/actions/platform.ts:243`). Deletion cascades every ticket, account
  and file right away. Make it admin-only, and consider a soft-delete with a
  grace period (e.g. 30 days) and an export before the purge.
- Platform sessions last 7 days, the same as customers. Use a shorter absolute
  lifetime and an idle timeout for staff.
- Missing tools platform staff will need: a read-only "view as" for support
  investigations (audit-logged), workspace usage numbers (tickets, seats,
  storage, AI calls), and a way to resend or change a workspace owner.

### 2.4 Attachments in Postgres, and a 21 MB body limit on every action
`next.config.ts` raises `serverActions.bodySizeLimit` to 21 MB **for every
server action**, including unauthenticated ones such as contact, sign-up and find-workspace.
Each upload is buffered in memory, sent through RSC serialization as a
`Uint8Array`, stored as `bytea`, and read back whole into memory on download
(`app/api/attachments/[id]/route.ts`). The database grows fast, backups get
heavy, and a few concurrent large posts can exhaust memory on a small
instance.

**Do:** move files to object storage (R2 or S3) with **presigned direct uploads**
and short-lived signed download URLs after the same authorization check. Then
drop the body limit back to near the default. Also check file signatures (magic
bytes), not only the browser-supplied `contentType`, and plan for malware
scanning if customers can upload ZIPs and PDFs to staff.

### 2.5 No route-level error, 404 or loading UI
There isn't a single `error.tsx`, `global-error.tsx`, `not-found.tsx` or
`loading.tsx` in `app/`. `ComponentErrorBoundary` is a client class boundary.
It doesn't catch server-component errors, such as the DAL throwing
`UnauthorizedError`, `ForbiddenError` or `TenantSuspendedError`, or a database outage. Those
show Next's default error page, and `notFound()` shows an unbranded 404.

**Add:** `app/global-error.tsx`; an `error.tsx` + `not-found.tsx` in `(root)` and
in `t/[tenant]` (branded per workspace); and `loading.tsx` skeletons for the
ticket lists and the ticket thread, which run several queries.

### 2.6 The agent queue lacks the basics
Staff have only *All / Unanswered / Answered* (`lib/data/dal/tickets.ts:281-318`).
Missing pieces agents expect from day one:
- **Search** across subject, description, requester and ticket ID. The GIN tsvector index
  already exists and is only used by the AI.
- **Filters**: status, priority, category, assignee, and *Assigned to me* / *Unassigned*.
- **Sort by SLA due**, with "breaching soon" highlighted.
- Bulk actions: assign, change status, close.
- Saved views; canned responses or macros; tags; merging duplicate tickets;
  CC'ing teammates and followers.
- Customer-side search and filtering of their own tickets once lists grow.

### 2.7 The SLA model is too simple to trust
`slaDeadlineFor(createdAt, priority)` is wall-clock hours from creation:
- no business hours, weekends or holidays, and no workspace timezone;
- the clock doesn't pause in `pending` / `on_hold` (waiting on the customer);
- there's only one deadline: first response and resolution aren't separated;
- no breach warning, notification or escalation (nothing runs on a schedule);
- "Resolved today" and "tickets by day" use `date_trunc('day', now())` in the
  **database's** timezone (UTC). A workspace in Lagos or LA sees the wrong day.

**Do:** add a per-workspace timezone and business-hours setting, store
first-response and resolution targets separately, pause while waiting on the
customer, and add a scheduled job (Vercel Cron, or a worker) that warns before a
breach.

---

## 3. Medium — correctness and robustness

1. **Lost updates in ticket writes.** `replyToTicket` and `updateTicket` read
   the ticket *before* the transaction, then write values computed from that
   read (`status: ticket.status`, `firstResponseAt: ticket.firstResponseAt ??
   now`). An agent changing the status while a customer replies can be silently
   overwritten. **Fix:** `SELECT … FOR UPDATE` inside the transaction, or compute
   in SQL (`coalesce(first_response_at, now())`,
   `case when status in ('resolved','closed') then 'open' else status end`).
2. **No upper bound on new tickets.** `createTicket` checks minimum lengths only.
   Replies are capped at 10,000 characters, but subject and description aren't.
   Add caps (e.g. subject 200, description 10,000), with matching `check`
   constraints in the database.
3. **One customer can use up the workspace's AI quota.** Every ticket triggers
   triage through `after()`, which takes a slot of the *workspace's* daily AI
   allowance. There's no per-user ticket rate limit, so a verified customer
   scripting tickets floods the queue and turns AI off for everyone. Add a
   per-user creation limit (e.g. 10/hour), and skip auto-triage past a
   per-requester threshold.
4. **One agent's reply clears every teammate's notifications** for that ticket
   (`lib/data/actions/tickets.ts`, the `like(notifications.href …)` update).
   That's deliberate, but a lead watching the ticket loses track of it. Scope it to the
   assignee plus the replier, or make it an opt-in. Also `like()` is used where
   `eq()` is meant.
5. **Data grows with no cleanup.** `notifications`, `activity_log`,
   `contact_messages` and expired `auth.verification` rows (resets, handoffs,
   invites) are never purged. Add a scheduled cleanup and retention settings.
6. **Verification tokens aren't bound to a workspace.** All instances share
   `BETTER_AUTH_SECRET`, and email-verification tokens resolve the user by email
   inside whichever instance receives them. So a link minted for `acme` would verify the
   same address in `globex` if opened on that host. The impact is low (the person
   owns the inbox), but either derive a per-workspace secret or check the
   workspace in a hook.
7. **Connection budget.** `max: 10` per instance across many serverless
   instances will exhaust Postgres. Document using Neon's pooled endpoint or
   PgBouncer, and lower `max` on serverless.
8. **Inconsistent error contract.** Most actions return `ActionResult`, but
   `markNotificationRead` throws (`requireActor()` with no try/catch). The
   pattern `let actor; try { actor = await requireX() } catch { return fail(…) }`
   is repeated about 30 times. A small `withActor(requireX, fn)` helper removes it.
9. **The `DISABLE_RATE_LIMIT=1` escape hatch works in production.** Ignore it
   when `NODE_ENV === "production"`.
10. **The contact form has no Turnstile**, unlike sign-up and register. It's
    unauthenticated and lands in the platform inbox, so add it.

---

## 4. Compliance, privacy and the business layer

- **No Privacy Policy or Terms pages**, and none linked from sign-up or register.
  You collect personal data and (optionally) send ticket content to Google
  Gemini. You need both pages, plus a sub-processor list (Google, Resend, the DB
  host).
- **AI is a global switch** (`GEMINI_API_KEY`). There's no per-workspace opt-in
  or opt-out. Many customers will require "don't send our data to an LLM".
  Add a workspace setting, default off or clearly disclosed, and show it in
  the admin area.
- **Right to erasure vs snapshots.** Deleting an account nulls `creator_id`, but
  `creator_name` / `creator_email` / `author_name` snapshots stay forever.
  Decide on a policy (anonymise on deletion, e.g. "Deleted user") and
  document it.
- **No data export** for a customer ("download my data") or for a workspace
  (tickets as CSV/JSON before leaving or deletion).
- **Billing isn't built.** The pricing page exists, but there's no plan,
  seat limit, trial or Stripe integration. Even before charging, model a `plan`
  on `organizations` so limits (seats, storage, AI calls) come from one place.
- **No workspace self-service lifecycle.** Owners can't rename the workspace
  slug or delete their own workspace from the tenant side, so only platform staff can.

---

## 5. Operations and deployment

- **No error tracking or observability.** There's only `console.*`. Add Sentry (or
  similar) for server and client, structured logs with a request ID and tenant
  slug, and a `/api/health` route that checks the database.
- **No deployment story in the repo.** There's no Dockerfile, `vercel.json` or
  deploy doc. Custom domains need on-demand TLS (Caddy `ask`) or Cloudflare for
  SaaS / Vercel domains API, and the docs leave that "once hosting is chosen".
  Choose it, because it decides items 2.2, 2.4 and 3.7.
- **Migrations in production.** Document when `db:migrate` runs (pre-deploy
  step), and the rule that migrations must be backward-compatible with the running
  version. `0000_baseline.sql` reset history once. Make sure that can't happen
  after launch.
- **Backups and restore** aren't mentioned anywhere. They matter more while
  attachments live in the database.
- **Background work runs inside requests** (`after()` for triage, emails inline). Once
  emails, SLA warnings and cleanup exist, you need a real job runner (Inngest,
  Trigger.dev, a cron, or a Postgres-backed queue).

---

## 6. Code quality and maintainability

- `lib/data/actions/tickets.ts` (872 lines) mixes tickets, **people/team
  management**, ownership transfer and notifications. Move the people and team
  actions to `actions/people.ts` and notifications to `actions/notifications.ts`.
- Status and category labels are worked out in several places: `labelFor()` in
  tickets actions, the hard-coded category mapping in `getAdminStats`, and
  `lib/ticket-config.ts`. Use the config as the single source.
- `addToTeam` (promote a self-registered customer to agent) predates invitations,
  and its comment says so. Now that invitations exist, consider removing it or
  limiting it. Promoting a self-signed-up account to staff is a social-engineering
  path.
- `export const pool` in `lib/db/index.ts` is unused. Remove it.
- `@types/node ^20`, but CI runs Node 22, and there's no `engines` field or
  `.nvmrc`. Pin the Node version in one place.
- There's no coverage reporting. Unit tests cover pure rules well. Server actions are
  covered only through e2e.

---

## 7. Stale or misleading docs and comments

| Where | Says | Reality |
|---|---|---|
| `README.md` Stack | "Better Auth (email + password, **admin plugin**)" | admin plugin removed (migration `0002_drop_admin_plugin_columns`) |
| `lib/auth/index.ts` header | "Credentials sign-in, **no email verification yet**" | verification is on for workspaces |
| `lib/auth/index.ts:139` | deletion is guarded by the DAL | only the server action is guarded (see 1.2) |
| `lib/db/ssl.ts` | Neon certs aren't in the trust store | they're publicly trusted (see 1.3) |
| `lib/rate-limit.ts` | "acceptable for a prototype… Vercel" | it's used as the main brute-force control |
| `schema.ts` | "used from step 5", "step 7" | those steps are done; drop the roadmap references |

---

## 8. Remove or clean up

- `.claude/worktrees/` is a full copy of the repo that breaks `npm run lint`
  locally. Add `.claude/worktrees/` to `.gitignore` and to `globalIgnores` in
  `eslint.config.mjs` (commit `.claude/launch.json` if you want it shared).
- `images/` is an empty directory.
- `.db-backup/pre-reset-*.json` is a local DB dump. It's gitignored, but it's
  personal data on disk. Delete it once it's no longer needed.
- `scripts/make-favicons.py` and `scripts/gen-favicon.mjs` do the same job. Keep one.
- `designsystem.md` sits at the root while `design/` and `docs/` hold the rest.
  Move it into `docs/` or `design/`.
- The `"log"` email driver as the production default (see 1.4).
- The legacy `/platform → /admin/platform` redirect, once nobody uses old links.

---

## 9. Suggested order of work

1. **This week (security):** upgrade Next and better-auth (1.1); close the
   Better Auth endpoint bypass and add tests for it (1.2); verify DB TLS (1.3); stop logging
   email bodies (1.4); add security headers (1.5); make org deletion admin-only (2.3).
2. **Before first real customer:** outbound ticket emails (2.1); shared rate
   limiting and trusted client IP (2.2); error, 404 and loading pages (2.5);
   lost-update fixes and input caps (3.1, 3.2); privacy and terms pages with an AI opt-in
   (4).
3. **Next product milestone:** queue search, filters and "mine" (2.6); SLA business
   hours, pausing and breach alerts with a job runner (2.7, 5); attachments to
   object storage (2.4); MFA for platform and owners (2.3).
4. **Then:** inbound email, billing and plans, data export, observability, and
   retention jobs.
