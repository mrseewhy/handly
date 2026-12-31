# Multi-tenancy design

Status: **built and live** at `handly.com.ng` · Written 2026-12-17 · Last updated 2026-12-31

Handly is a multi-tenant help desk: organisations register on the root domain, choose a subdomain, and run their own isolated Handly there. It began as a single helpdesk with one pool of users and tickets, and this document is the design that changed it.

It is kept for the reasoning. Sections written before the work say "today" for the old single-tenant app and "will" or "becomes" for what is now in place; the **Changes** lines list what was then changed. Where the result differs from the plan, a note marked *As built* says so, and the note wins. The examples use `handly.com`.

## 1. Decisions

| Topic | Decision |
|---|---|
| Who can register on the root domain | **Organisations only.** The form creates the organisation and its owner account. |
| Customers | **Open sign-up** on the organisation's subdomain (`acme.handly.com/sign-up`). |
| Staff | **Invite only.** Admins invite agents and admins. Nobody can sign up as staff. |
| Identity | **Separate accounts per organisation.** `jane@x.com` at Acme and `jane@x.com` at Globex are two unrelated accounts with separate passwords. |
| Roles inside an organisation | **Owner, Admin, Agent, Customer** (see §6). |
| Platform staff | A **platform console** on the root domain (`/admin/platform`) that lists, suspends and deletes organisations. |
| Existing data | **Start fresh.** The schema is rewritten; existing rows are dropped; the seed creates demo organisations. |

## 2. Goals and non-goals

**Goals**

- An organisation can never read, change, search or be suggested another organisation's data, including through the AI features.
- One codebase, one deployment and one database serve every tenant.
- Isolation rests on a small number of choke points that tests can cover, not on every query remembering a filter.

**Not in this phase** (see §15)

- Billing and plans
- Per-organisation branding beyond the name
- Moving an organisation to a new subdomain

## 3. Domains and hosts

```
handly.com                  root: marketing, organisation sign-up, super-admin console
www.handly.com              redirects to handly.com
acme.handly.com             tenant "acme": the helpdesk (customer + staff areas)
receipts.acme.com           optional custom domain for "acme", same workspace (§14)
<reserved>.handly.com       404 (see reserved list)
```

Every workspace always has its `<slug>.handly.com` address. A custom domain is an optional second address for the same workspace, added later from settings (§14, step 8).

`ROOT_DOMAIN` is a new environment variable: `handly.com` in production and `localhost:3000` in development. Local tenants are `acme.localhost:3000`. Browsers resolve `*.localhost` to 127.0.0.1 without editing `/etc/hosts`.

### Subdomain rules

- 3 to 30 characters, `a-z`, `0-9` and `-`, no leading or trailing hyphen, no `--`.
- Stored lowercase and unique.
- **Fixed after creation** in this phase. Renaming would break every bookmark, session and emailed link. Renames are a later feature, with redirects.
- **Reserved** (never available): `www`, `app`, `api`, `admin`, `platform`, `auth`, `login`, `signin`, `signup`, `mail`, `email`, `smtp`, `status`, `help`, `support`, `docs`, `blog`, `static`, `assets`, `cdn`, `dev`, `staging`, `test`, `demo`, `handly`, plus anything in an obvious-abuse list (brand names of banks and payment providers). The list lives in one module and is unit-tested.

## 4. Request routing

### 4.1 Proxy (`proxy.ts`)

Next 16's proxy runs on the Node.js runtime. It stays cheap: it **parses the host and rewrites the path** but does not query the database.

1. Read the `host` header and strip the port. If it equals `ROOT_DOMAIN`, the request is for the **root app**. If it is `<label>.ROOT_DOMAIN` with a single valid, non-reserved label, it is for **tenant `<label>`**. Anything else returns 404.
2. **Root host:** serve as is. Block `/t/*` (the internal tenant segment) with 404.
3. **Tenant host:** rewrite `/<path>` to `/t/<label>/<path>`. The browser URL stays `acme.handly.com/<path>`.
4. Keep today's session-cookie gate, applied to the paths that need it on each kind of host.

A request to `acme.handly.com/t/globex/...` is rewritten to `/t/acme/t/globex/...`, which matches nothing and returns 404. The tenant in the path therefore always comes from the host.

### 4.2 App directory

```
app/
  (root)/                      handly.com
    (marketing)/               /, /features, /pricing, /about, /contact, /privacy, /terms
      register/                organisation sign-up
      sign-in/                 workspace finder: enter a subdomain, go to its sign-in
    admin/platform/            platform console, with its own /admin/platform/sign-in
  t/[tenant]/                  <tenant>.handly.com (via rewrite)
    layout.tsx                 resolves the tenant; 404 if missing, "suspended" page if suspended
    (auth)/                    /sign-in, /sign-up, /forgot-password, /reset-password, /invite/[token]
    (dashboard)/dashboard/...  customer area (moved from today's app/(dashboard))
    (admin)/admin/...          staff area (moved from today's app/(admin))
  api/
    auth/[...all]/route.ts     resolves the tenant from the host itself (see §5)
    attachments/[id]/route.ts  tenant-scoped
    domains/tls-check          may a certificate be issued for this name? (§13, step 8)
    cron/maintenance, health   daily job and health check (go-live.md)
```

The tenant home page (`acme.handly.com/`) sends signed-in users to their area and shows a minimal page with the organisation's name and Sign in / Sign up links to everyone else.

### 4.3 Resolving the tenant: `requireTenant()`

A new DAL module, `lib/data/dal/tenant.ts`:

- `getTenant()` reads the host through `headers()`, parses it with the same function the proxy uses, and loads the organisation by slug. It is wrapped in `cache()` so it runs once per render.
- `requireTenant()` throws `notFound()` when the organisation is missing and a `TenantSuspendedError` when it is suspended.
- The `[tenant]` route param is used **only to check** that it matches the host. The host is the source of truth.

Server actions and route handlers run on the same host as the page, so they resolve the tenant the same way.

**Changes:** `proxy.ts` rewritten, routes moved under `app/(root)` and `app/t/[tenant]`, new `lib/tenant-host.ts` (pure host parser plus reserved list, unit-tested), new `lib/data/dal/tenant.ts`.

## 5. Authentication

Better Auth stays. It needs three changes: users scoped to an organisation, a base URL per host, and cookies that stay on their own subdomain.

### 5.1 Users scoped to an organisation

`auth.user` gets an `organization_id` column. Email is unique on `(organization_id, email)`, not globally. Platform super-admins have `organization_id = NULL` and live in the same table.

Better Auth looks users up by email (sign-in, sign-up's "already exists" check, password reset). To make those lookups tenant-scoped, Handly builds **one Better Auth instance per tenant** and gives it a **wrapped Drizzle adapter**:

- Every `findOne`, `findMany`, `count`, `update`, `updateMany`, `delete` and `deleteMany` on the `user` model gets an extra `organization_id = <tenant>` condition (`IS NULL` for the root instance).
- Every `create` on `user` sets `organization_id`.
- Sessions, accounts and verification rows reach users only through `user_id`. Each instance also checks that a session's user belongs to its organisation before returning the session, so a session token from one tenant is useless on another even if it were copied across.

Instances are cached in memory by organisation id, with a size limit. `lib/auth/index.ts` exports `getAuthFor(organizationId)` in place of the old single `auth` proxy, and app code reaches it through `getWorkspaceAuth()` in the tenant DAL. The wrapper is `lib/auth/scoped-adapter.ts`. `app/api/auth/[...all]/route.ts` resolves the tenant from the host and dispatches to that tenant's instance.

Alternatives considered:

- **Better Auth's organization plugin.** It models one user who belongs to many organisations, which is the opposite of our decision. Rejected.
- **Namespacing emails** (storing `acme:jane@x.com`). It leaks into every email and display and breaks password-reset and email tooling. Rejected.
- **Postgres row-level security on `auth.user`.** It's sound, but needs a transaction per auth call to set the tenant. It's kept as a later hardening step (§9.3) rather than the primary mechanism.

### 5.2 Base URL and trusted origins

Use Better Auth's dynamic `baseURL` with `allowedHosts: [ROOT_DOMAIN, "*." + ROOT_DOMAIN]`. Reset links, redirects and callbacks are then built from the host the request came in on, so an Acme reset email links to `acme.handly.com`. `trustedOrigins` becomes a function that returns the request's own origin when it parses as root or a valid tenant.

*As built:* each instance allows exactly its own hosts: the workspace's subdomain and its active custom domain, or the root domain for platform staff. No `trustedOrigins` function was needed. Over HTTP, `/api/auth` serves only emailed links and the handoff (`lib/auth/http-allowlist.ts`); everything else is a 404 and goes through server actions, which add Turnstile, rate limits and the ownership rules.

### 5.3 Cookies

- **Host-only cookies** (no `Domain` attribute, and `crossSubDomainCookies` stays off). A session set on `acme.handly.com` is never sent to `globex.handly.com` or `handly.com`.
- The cookie name stays the same on every host. Host-only scoping already keeps the cookies apart.

### 5.4 From organisation sign-up to the tenant

The root form (`handly.com/register`) collects the organisation name, subdomain, owner name, email and password. In one transaction it:

1. validates the subdomain (format, reserved, unique) and rate-limits by IP,
2. creates the `organizations` row,
3. creates the owner user (`role = owner`) through that tenant's auth instance,
4. creates a **single-use handoff token** (random, about 60 seconds, stored hashed in `auth.verification`),
5. redirects to `https://acme.handly.com/api/handoff?token=…`. That route consumes the token, creates a session on the tenant host and redirects to `/admin`.

The root host cannot set a cookie for the subdomain, which is why the handoff step exists. If the handoff fails or expires, the owner lands on `acme.handly.com/sign-in` with a note to sign in with their password.

*As built:* Better Auth's `one-time-token` plugin hands over an existing session, which the root domain does not have, so the handoff is a small plugin of our own (`lib/auth/handoff-plugin.ts`) at `GET /api/auth/handoff`. The token is 256 random bits, only its SHA-256 is stored (in `auth.verification`), it lives 2 minutes and works once. Because the endpoint runs on the workspace's own auth instance, a token for one workspace's user signs nobody in on another. The organisation, owner account and audit entry are written in one transaction, outside Better Auth's sign-up (which cannot join a transaction), using Better Auth's own password hashing (`lib/data/accounts.ts`). A deleted workspace's subdomain is held for 30 days.

### 5.5 Customer sign-up, staff invites and password reset

- **Customer sign-up** on `acme.handly.com/sign-up` creates a `customer` in Acme, and nothing else. Sign-up on the root host is for organisations only.
- **Staff invites:** an admin enters an email and a role (agent or admin). An `invitations` row with a hashed token and a 7-day expiry is created, and the link `acme.handly.com/invite/<token>` lets the person set a name and password. If an Acme customer already has that email, the invite **upgrades** that account instead of creating a second one, after the person signs in.
- **Password reset** is tenant-scoped automatically, because the reset request looks the user up through the tenant's instance.
- **Email delivery:** today reset links are written to the server log. With open sign-up across many tenants that stops being acceptable: invites, resets and later email verification all need a real provider. Choosing one is a **prerequisite for launch** (§13), though not for building the rest.

*As built (after step 8):* `lib/email` sends invitations, password resets, email confirmations and ticket updates through one `sendEmail()` with three senders (`EMAIL_DRIVER`): `outbox` (the development default: kept in memory and readable at `/dev/mail`), `resend` (Resend's API) and `log` (the production fallback: delivers nothing and logs one line per email, never the body, because emails carry sign-in and reset links). Customers confirm their email before they can open tickets; signing in does not require it. Staff who join through an emailed invitation count as confirmed. Ticket updates go to the customer (ticket received, staff reply, resolved, closed) and to staff (new ticket, customer reply, assigned), after the change commits and only to confirmed addresses. Going live with real email is configuration: `EMAIL_DRIVER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM` on a domain verified with Resend.

### 5.6 Remove the admin plugin

Better Auth's `admin` plugin is not called anywhere in the app, but it exposes endpoints (`/api/auth/admin/*`) that only understand a global `role === "admin"`. It is removed, along with the `impersonated_by`, `banned`, `ban_reason` and `ban_expires` columns. Roles and suspensions are handled by our own DAL: `auth.user.suspended_at` / `suspended_reason`, a Better Auth `session.create` hook that refuses suspended accounts, and `setUserSuspended` deleting the account's sessions. Migration 0001 copies any existing bans across before 0002 drops the plugin's columns.

**Changes:** `lib/auth.ts` rewritten (tenant-scoped instances, wrapped adapter, dynamic base URL), auth route handler, new handoff route, invite flow, `lib/data/actions/auth.ts` updated, admin plugin removed.

## 6. Roles and permissions

`auth.user.role` holds one of `owner | admin | agent | customer` for tenant users, or `platform_admin` / `platform_manager` for root users (where `organization_id` is NULL). Each user belongs to exactly one organisation, so a membership table is not needed.

| Capability | Owner | Admin | Agent | Customer |
|---|:-:|:-:|:-:|:-:|
| Create and view own tickets, reply | ✓ | ✓ | ✓ | ✓ |
| View all tickets, reply, internal notes | ✓ | ✓ | ✓ | |
| Assign tickets, change status and priority | ✓ | ✓ | ✓ | |
| Use AI triage and drafts | ✓ | ✓ | ✓ | |
| View and manage customers (suspend, delete) | ✓ | ✓ | | |
| Invite staff, change staff roles, remove staff | ✓ | ✓ (not owners) | | |
| Custom domain, AI on or off | ✓ | ✓ | | |
| See everyone's activity | ✓ | ✓ | | |
| Transfer ownership | ✓ | | | |

Rules:

- *Not built:* renaming an organisation, and an owner deleting their own organisation. Only platform admins delete organisations (§10).
- There is always **exactly one owner**. The owner cannot delete their account or be demoted without first transferring ownership to an admin.
- Nobody can change their own role.
- Today's `Role = "admin" | "customer"` in `lib/data/dal/session.ts` becomes the four roles, with helpers `requireStaff()` (owner, admin, agent), `requireOrgAdmin()` (owner, admin) and `requireOwner()`. `requireAdmin()` call sites move to whichever of those fits. *As built:* the guards are `requireStaff()` and `requirePeopleManager()` (owner, admin); ownership transfer checks for the owner itself.
- The `/admin` area is for staff. Menu items are shown or hidden by role, and every action checks its role again in the DAL.

## 7. Data model

### 7.1 New tables

```
organizations
  id                  text pk
  slug                text unique, not null           -- the subdomain
  name                text not null
  status              enum(active, suspended) default active
  suspended_at        timestamptz
  suspended_reason    text
  next_ticket_number  integer not null default 1       -- see 7.3
  created_at, updated_at

invitations
  id, organization_id → organizations (cascade)
  email, role (admin|agent), token_hash unique, invited_by → user
  expires_at, accepted_at, created_at
  unique (organization_id, email) where accepted_at is null

platform_audit_log
  id, actor_id → user, action (org_created|org_suspended|org_restored|org_deleted),
  organization_id (no FK; the org may be gone), organization_slug, detail jsonb, created_at
```

*As built:* `organizations` also has `ai_enabled` (the workspace's AI switch). Three more tables came later: `domains` (§14), `ai_usage` (§9.2) and `rate_limits` (request counters shared by every server instance). `platform_audit_log` also records staff changes.

### 7.2 Every tenant table gets `organization_id`

`auth.user` (nullable, for platform admins), `tickets`, `ticket_replies`, `attachments`, `activity_log`, `notifications`, `ai_suggestions` and `invitations` all get `organization_id text not null references organizations(id) on delete cascade`. Deleting an organisation removes all of its data in one statement.

**References across tenants are impossible at the database level.** Each tenant table gets `unique (organization_id, id)`, and child tables reference parents through **composite foreign keys**:

- `ticket_replies (organization_id, ticket_id) → tickets (organization_id, id)`
- `tickets (organization_id, assignee_id) → auth.user (organization_id, id)`. An Acme ticket can't be assigned to a Globex agent even if the DAL had a bug.
- The same applies to `creator_id`, `author_id`, `uploader_id`, `notifications.user_id`, `ai_suggestions.ticket_id` and `decided_by`.

Nullable user references (`set null` on account deletion) use `ON DELETE SET NULL (assignee_id)`, so only the user column is nulled and the organisation column is left alone. **That syntax needs Postgres 15 or later.** Drizzle's schema builder can't express the column list, so these foreign keys are written as raw SQL in the migration, with a comment in `schema.ts` pointing to them.

`contact_messages` stays **platform-level**. The contact form is only on the root marketing site, and its messages move from the tenant admin area into the super-admin console.

Indexes: every existing btree index gets `organization_id` as its first column (for example `(organization_id, status)`, `(organization_id, updated_at)`), because every query filters on it. The full-text GIN index on `to_tsvector(subject || ' ' || description)` stays as it is, and Postgres combines it with the `(organization_id, status)` index. If that turns out to be slow for large tenants, a combined GIN index with the `btree_gin` extension is the next step, but only after measuring.

### 7.3 Ticket numbers per organisation

Today `HND-<n>` comes from one global identity column, and the display id is the primary key. With many tenants that would leak volume (Acme's first ticket being HND-5731) and collide if made per-tenant.

- *As built in step 2:* `tickets.id` stays the display id (`HND-12`), and the primary key is `(organization_id, id)`. Every child table references `(organization_id, ticket_id)`. This is as safe as an opaque id (an id alone never identifies a ticket) and leaves URLs and the code that uses `ticket.id` unchanged. The original plan was an opaque random id.
- `tickets.number integer not null` is unique on `(organization_id, number)`.
- When a ticket is created, the number comes from `UPDATE organizations SET next_ticket_number = next_ticket_number + 1 WHERE id = $1 RETURNING next_ticket_number - 1`, in the same transaction as the insert. The row lock serialises creation per tenant without blocking other tenants.
- The display id stays `HND-<number>` and URLs stay `/tickets/HND-12`, resolved by `(organization_id, id)`. A per-organisation prefix (`ACME-12`) is a small later addition (`organizations.ticket_prefix`).
- `lib/ai/guardrails.ts` matches `\bHND-\d+\b`, which still works.

### 7.4 Migrations

We're starting fresh, so the six existing migrations are replaced by **one new baseline migration**, and the database is reset in each environment. That is destructive by design: it drops the current tables and data.

**Changes:** `lib/db/schema.ts` rewritten, `drizzle/` reset to a new baseline, `scripts/seed.ts` rewritten (§11).

## 8. Data access layer

Today every DAL function resolves the actor through `requireActor()` and the queries assume a single tenant. After this change:

- `requireActor()` returns `{ ...actor, organizationId }`, and checks that the session user's `organization_id` equals `requireTenant().id`. A mismatch is treated as signed out.
- **Every query on a tenant table filters on `organization_id`**, and every insert sets it from the actor or the tenant, never from client input. Within the DAL, a small helper (`tenantScope(table, orgId)`) produces the condition, so the pattern is easy to spot in review.
- Lookups by id (`getTicket(displayId)`, attachment download, notification read) always use **id AND organization_id**, so another tenant's id returns "not found", not "forbidden". Existence isn't leaked either.
- `lib/data/dal/people.ts` (user lists, promote, ban, delete) becomes staff and customer management inside one organisation, following the role rules in §6.
- `app/api/attachments/[id]/route.ts` resolves the tenant from the host and loads `(organization_id, id)`.
- Rate-limit keys include the request's host (`sign-in:acme.handly.com:<ip>`), and counters live in Postgres. Organisation registration gets its own strict limit. *As built:* Cloudflare Turnstile also protects organisation sign-up (`/register`, action `register`) and customer sign-up on every workspace (action `signup`). The server checks the token's action and that it was issued on the very host the form was submitted from (`lib/turnstile`). Outside production, Cloudflare's always-pass test keys are used when no keys are set; production refuses sign-up without real keys, and refuses test-key results.

## 9. AI isolation

### 9.1 Drafts must use only the tenant's history

`findSimilarResolved()` in `lib/data/dal/ai.ts` grounds drafts in other resolved tickets. Without a tenant filter, it would put **Globex's support history into Acme's drafts**, which is the most damaging leak this design has to prevent.

- `findSimilarResolved` takes the organisation id and filters both the ticket search and the answers query on it.
- The draft check that blocks other customers' names and ticket ids stays as it is. It is a second line of defence, not the isolation mechanism.

### 9.2 Triage, storage and cost

- `ai_suggestions` carries `organization_id`. `triage-job.ts` receives it from `createTicket` and writes it.
- Gemini uses one platform API key. *As built:* every model call takes a slot of the workspace's daily allowance (`ai_usage`, `AI_DAILY_LIMIT`, default 200), counted and checked in one atomic statement, so one tenant can't exhaust the shared quota. Staff see today's usage on their dashboard.

### 9.3 Tests

- An integration test seeds two organisations with near-identical resolved tickets, then asserts that a draft request in one only ever retrieves tickets from that organisation. *As built:* `tests/integration/ai-isolation.test.ts`, with a positive control (the other workspace does find its own answer) and colliding ticket ids; it fails if the workspace filter is removed. `tests/integration/ai-usage.test.ts` covers the allowance.
- The offline evaluation (`evaluation/`) tests the model and prompts, not retrieval, so it doesn't change. The cross-tenant guarantee is tested where retrieval happens, in the database tests.

## 10. Super-admin console

On the root domain at `handly.com/admin/platform`, signed in through `handly.com/admin/platform/sign-in` with a platform account (`organization_id = NULL`). The old `/platform` address redirects there.

*Roles (December 2026):* platform staff are **admins** or **managers** (`lib/roles.ts`). Both see the overview, organisations and contact messages, and both can suspend and restore organisations. Only admins delete organisations, manage staff (invite them, change their role, suspend and restore them) and see everyone's activity. Nobody can change their own role or suspend themselves, and the console always keeps one active admin (`staffChangeRefusal` in `lib/platform-rules.ts`). Staff changes are recorded in the audit log alongside organisation changes.

*Layout:* a dashboard with a sidebar, like the workspace areas: Overview (platform-wide counts, newest organisations, recent activity), Organisations, Messages, Staff (admins only), Platform activity (admins only) and My activity.

*Activity:* everyone has **My activity**, the changes they made themselves, seen only by them. Admins also have **Platform activity** (formerly the audit log, `/admin/platform/audit` redirects to it): every organisation and staff change by everyone, filterable by person. The overview's recent activity is the platform's for admins and the manager's own for managers. An organisation's page keeps its own history for every staff member, since it explains the organisation's state. Sign-ins are not recorded. Workspaces follow the same rule: **My activity** for everyone, **Workspace activity** (filterable by person) for owners and admins only.

*As built:* the root domain has its own Better Auth instance, scoped by the same adapter wrapper to accounts with no workspace, with sign-up turned off. So workspace accounts cannot sign in to the console, and platform staff cannot sign in to any workspace. `getPlatformActor()` also requires a platform role and reads it fresh from the database, so a role change or suspension applies at once. The console's data layer (`lib/data/dal/platform.ts`) offers counts per organisation but no way to read tickets.

- The **first** admin is created by a CLI script (`npm run platform:create-admin`). After that, admins invite staff from the Staff page: the invitee gets an email with a link to choose a password, valid for 7 days. The link is a Better Auth password-reset token created through Better Auth's own adapter, so it is stored and checked like any reset; resetting creates the password login. Staff can also reset a forgotten password from the sign-in page.
- **Organisations list:** name, subdomain, owner email, created date, status, ticket and user counts.
- **Organisation detail:** the same, plus Suspend (with a reason), Restore and Delete.
- **Suspend:** the tenant layout and `requireTenant()` show a "This workspace is suspended" page, and all of its sessions are revoked. Data is kept.
- **Delete:** platform admins only (managers can suspend and restore). Allowed only for an already-suspended organisation, and the slug must be typed to confirm. It cascades through every tenant table. The slug stays reserved for 30 days so it can't be re-registered at once by someone else.
- **Contact messages** from the marketing site.
- Every action is written to `platform_audit_log`.
- Platform admins **cannot read tenant tickets** in this phase. If support access is needed later, it should be explicit, time-limited and audited, not a default view.

## 11. Local development, seed and configuration

- `.env.example` gains `ROOT_DOMAIN=localhost:3000`. `BETTER_AUTH_URL` is removed (the base URL is dynamic).
- `next.config.ts`: `allowedDevOrigins: ["*.localhost"]`. Server actions need no `allowedOrigins` change, because the `Origin` and `host` of a tenant page are the same.
- **Seed:** two organisations (`acme`, `globex`), each with an owner, an agent, customers and tickets, including **one email that exists in both** to exercise per-tenant identity. It also creates a suspended workspace (`initech`), a platform admin and a platform manager. `npm run db:seed` prints the sign-ins.
- **Production hosting:** needs a wildcard DNS record (`*.handly.com`) and a wildcard TLS certificate. Production runs on Vercel with DNS at Cloudflare; see [go-live.md](go-live.md).

## 12. Testing

| Level | What it proves |
|---|---|
| Unit (`tests/`) | Host parsing (root, tenant, reserved, malformed, ports, uppercase, `www`), subdomain validation, role permission rules, ticket display ids |
| Integration (`tests/integration/`) | The same email can sign up at two organisations. Reads by id across tenants return not found. Composite FKs reject cross-tenant assignment and replies. Ticket numbers start at 1 per organisation and stay unique under concurrent creation. AI similar-ticket search stays inside the tenant. Deleting an organisation removes all of its rows. |
| End-to-end (`e2e/`) | Register an organisation and land in its admin area on the subdomain. A customer signs up on the subdomain. A session cookie from `acme.localhost` is not sent to `globex.localhost`. Staff invite and accept. A suspended organisation shows the suspended page. The super-admin can suspend and restore. |

There is also one **cross-tenant sweep test**. With a signed-in Acme user, it requests every tenant route and every attachment and ticket id that belongs to Globex, and asserts 404 for each. It is the regression net for anyone who adds a query without the tenant filter later.

## 13. Delivery plan

Every step is done. Each entry records what was true when that step landed; later steps changed some of it.

1. **Foundations:** host parser, reserved list, `ROOT_DOMAIN`, proxy rewrite, route move under `app/(root)` and `app/t/[tenant]`, `requireTenant()`. Unit tests. *Done.* Also brought forward: the `organizations` table (needed to resolve a tenant), Better Auth's per-host base URL, tenant-aware `revalidatePath`, and the root workspace finder. Until step 5, the marketing "Get started" buttons go to `/contact`.
2. **Schema:** new baseline migration (organisations, `organization_id` everywhere, composite FKs, per-tenant ticket numbers, invitations, audit log), new seed. *Done.* Every insert sets `organization_id`, and sign-up stamps the new account with the workspace from the host. Adjusted: the admin plugin and its ban columns stay until step 3, because the plugin is what blocks suspended users from signing in. Only `acme` has data until step 4, because reads are not filtered by workspace yet.
3. **Auth:** tenant-scoped Better Auth instances with the wrapped adapter, host-only cookies, customer sign-up and sign-in per tenant, password reset per tenant. Replace the admin plugin with our own suspension check and drop its columns. Integration tests for per-tenant identity, including one email in two workspaces. *Done.* `/api/auth` returns 404 outside an active workspace. The e2e suite uses an empty `umbrella` workspace from its global setup, until step 4 seeds `globex`.
4. **DAL and actions:** tenant filter on every read, roles (owner/admin/agent/customer), attachments route, rate-limit keys. Seed `globex` with its own data. Cross-tenant sweep test. *Done.* Roles live in `lib/roles.ts`; guards are `requireStaff` and `requirePeopleManager`. The AI similar-ticket search is scoped here too (it is a read), leaving step 6 the AI isolation test and usage counts. Contact messages left the workspace admin area, because they are the platform's, not a workspace's: they return in step 7. The Admins page became Team (switch admin/agent, remove), and "Make admin" on Users became "Make agent". The owner cannot delete their own account until ownership can be transferred.
5. **Organisation sign-up and staff:** root registration form, handoff into the tenant, staff invites, ownership transfer. *Done.* Invitations have no email provider yet: the link is shown once to the inviter (only its hash is stored) and written to the server log. Someone new sets a name and password and is signed in through the handoff; someone with an account in the workspace signs in as that account to accept (the email must match). The owner can transfer ownership to an admin, after which the old owner is an admin.
6. **AI:** tenant-scoped similar-ticket search and triage, per-organisation usage counts. AI isolation test. *Done.* The search moved to `lib/ai/similar-tickets.ts` (it takes the database, so the test runs the real query). Usage is not just counted but capped per workspace per day.
7. **Super-admin console:** create-admin script, organisations list and detail, suspend/restore/delete, contact messages, audit log. *Done.* Suspending ends every session in the workspace; deleting needs a suspended organisation and the subdomain typed, and keeps the slug held for 30 days. Found and fixed along the way: a server-action `redirect()` to a same-origin URL can be followed by Next on the server, which with a root-domain auth instance spent the single-use handoff token. Handoff links are now opened by the browser itself (`window.location.assign`), and only workspace auth instances serve the handoff endpoint.
8. **Custom domains** (§14): `domains` table, add and verify a domain from workspace settings, proxy and auth recognise it, per-domain TLS, the subdomain redirects to the verified domain. *Done, host-neutral:* certificates are issued by whatever hosts the app; `/api/domains/tls-check` answers the "may I issue a certificate for this name?" question that on-demand TLS servers such as Caddy ask. Re-checking DNS on a schedule needs a cron on the chosen host, so at this step a domain was re-checked only when an owner or admin pressed "Check again" (step 9 added the daily job). Found and fixed along the way: signing out on a workspace rendered the root domain's workspace finder, because a server-action `redirect()` is rendered without going through `proxy.ts`; sign-out now navigates in the browser.
9. **Launch prerequisites:** an email provider account (the sending and confirmation code is built: it is configuration now), wildcard DNS and TLS, real Turnstile keys (the integration is built), Postgres 15+ confirmed, TLS issuance for custom domains on the chosen host, and a scheduled DNS re-check of custom domains. *Done:* production is live at `handly.com.ng` on Vercel, and the checklist is [`docs/go-live.md`](go-live.md). Adding a verified custom domain to the Vercel project is still a manual step. Also built for production: migrations on production deploys only (`npm run vercel-build`), a rate limiter shared across instances (Postgres), a daily maintenance job (Vercel Cron: DNS re-checks, expired-row cleanup), `/api/health`, and a startup check that logs missing configuration.

## 14. Custom domains

A company that owns a domain (`acme.com`) can serve its workspace at a hostname of its own, such as `receipts.acme.com`. It is optional: every workspace keeps `acme.handly.com`, and companies without a domain use that alone, with nothing missing.

```
acme.handly.com     ─┐
                     ├──►  Acme's workspace: one set of tickets, people and settings
receipts.acme.com   ─┘

globex.handly.com   ──►  Globex's workspace (no custom domain)
```

The address only decides which workspace a request is for, so a custom domain never moves or copies data, and every isolation rule in this document applies to it unchanged.

### 14.1 Flow

1. An owner or admin enters `receipts.acme.com` in workspace settings.
2. Handly shows the DNS record to create: `CNAME receipts.acme.com → custom.handly.com`. Only Acme can do this, at its DNS provider.
3. Handly checks for the record (on demand and on a schedule) until it appears. The record is the proof that Acme controls the hostname, so nobody can claim someone else's domain.
4. Handly obtains a TLS certificate for that hostname. A wildcard certificate cannot cover other people's domains, so each one needs its own, issued automatically (Vercel's domains API, Cloudflare for SaaS, or Caddy's on-demand TLS, depending on hosting). In production on Vercel, the domain is added to the project by hand for now.
5. Once verified and certified, the domain goes live and becomes the workspace's main address.

### 14.2 Changes

*As built:* `lib/domains/` holds the rules (validation, CNAME check with an injectable resolver), storage (takes the database, so it is tested in a rolled-back transaction), routing lookups (a short in-memory cache, used by `proxy.ts`), and `workspaceOrigin()` for the main address. Statuses are `pending` and `active`; a failed re-check puts an active domain back to `pending`, which stops the redirect. Each workspace's Better Auth instance now accepts exactly its own hosts (its subdomain and active custom domain) instead of anything under the root domain. Outside production, `*.localhost` custom domains skip the DNS lookup so the feature is testable locally. The settings page is at `/admin/domain` (owner or admin).


- **Data:** a `domains` table: `organization_id`, `hostname` (unique, lowercase), `status` (`pending`, `active`), `verified_at`, `last_checked_at`, `last_error`. One custom domain per workspace to start with.
- **Routing:** `parseHost()` can no longer tell the workspace from the hostname alone. Hosts that are neither the root nor `*.handly.com` are looked up in `domains` (active only), with a short in-memory cache so the proxy does not query the database on every request. Unknown hosts stay 404.
- **Auth:** each workspace's Better Auth instance allows its subdomain and its active custom domain. Cookies stay host-only, so a session on `receipts.acme.com` is separate from one on `acme.handly.com`; the redirect below means people only ever use one of them.
- **One main address:** while a custom domain is active, `acme.handly.com` redirects to it (except the handoff and invitation paths during setup). Reset links, invitation links and handoffs are built for the main address.
- **Fallback:** if the domain stops resolving or is removed, the redirect stops and the subdomain keeps working, so a workspace is never locked out by its DNS.
- **Safety:** reserved hostnames (anything under `handly.com`) cannot be added as custom domains; a hostname belongs to at most one workspace; removing a domain or deleting a workspace frees it.
- **Tests:** host lookup for active, pending and unknown domains; the subdomain redirect; sign-in, invitations and the isolation sweep on a custom domain; one domain never served for two workspaces.

## 15. Later

- **Billing and plans**, with per-plan limits on agents and AI calls.
- **Branding:** logo, colour, ticket prefix.
- **Row-level security** as a second net under the DAL: `SET LOCAL app.organization_id` per transaction and policies on every tenant table.
- **Subdomain renames** with redirects from the old slug.
- **Audited, time-limited support access** for platform staff.

## 16. Open questions, and how they were settled

1. **Email provider:** which one (Resend, Postmark, SES)? It blocks launch, not development. *Resend is wired in; another provider is one more sender in `lib/email/send.ts`.*
2. **Customer email verification:** with open sign-up, should a customer verify their email before they can open tickets? Recommended: yes, once a provider exists. *Decided and built: confirmation is required to open tickets, not to sign in.*
3. **Hosting:** Vercel or elsewhere? This decides how wildcard domains and TLS are set up, and how certificates for custom domains (§14) are issued. *Decided: Vercel. [deploy.md](deploy.md) covers running it on your own server.*
4. **Organisation sign-up abuse:** is Turnstile plus rate limiting enough, or should new organisations need approval in the super-admin console before going live? *Turnstile and rate limiting are built; approval before going live is not, and can be added if abuse appears.*
