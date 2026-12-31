# Going live

How Handly's production deployment is set up, and the checklist for doing it
again on another domain. Steps are in order.

**Production is live at `handly.com.ng`**: Vercel hosts the app, Neon the
database, Cloudflare the DNS. The examples use `handly.com`; read your own
domain. To run Handly on your own server instead, see
[deploy-quickstart.md](deploy-quickstart.md).

## 1. Domain

- [ ] Buy the domain (any registrar). Examples below use `handly.com`.
- [ ] In Vercel → Project → Settings → Domains, add `handly.com` and
      `*.handly.com`. The wildcard is what gives every workspace its
      subdomain. Create the DNS records Vercel shows, or move the nameservers
      to Vercel; Vercel then issues the certificates. Production keeps its
      DNS at Cloudflare.
- [ ] Optional: add `www.handly.com`; the app redirects it to `handly.com`.
- [ ] Custom domains for workspaces (`support.acme.com`): add a DNS record
      `custom.handly.com` → the CNAME target Vercel shows for the project. Workspaces point their
      CNAME at `custom.handly.com` (or set `CUSTOM_DOMAIN_TARGET`). Each
      verified custom domain must also be added to the Vercel project so it
      gets a certificate; until that is automated through Vercel's domains
      API, add them in the dashboard when a workspace verifies one.

## 2. Database

Production needs Postgres 15 or newer (Neon is fine; it runs 17+).

- [ ] Use a **separate** database for production, not the development one.
- [ ] If the production database still has the old single-tenant schema,
      reset it first. The multi-tenant baseline migration only applies to an
      empty database, and the deploy refuses to touch the old schema:
      ```sql
      DROP SCHEMA IF EXISTS drizzle CASCADE;
      DROP SCHEMA IF EXISTS auth CASCADE;
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
      ```
      This deletes all its data. Export anything worth keeping first.
- [ ] Set `DATABASE_URL` in Vercel for the **Production** environment only.
      Give Preview deployments their own database (or none): migrations run on
      production deploys only, and previews must never share production data.
- [ ] Do not run `npm run db:seed` against production: it deletes every
      account and organisation.

Migrations run automatically: Vercel uses `npm run vercel-build`, which runs
`scripts/deploy-migrate.ts` (production deploys only, under an advisory lock)
and then `next build`. They connect directly even when `DATABASE_URL` is
Neon's `-pooler` address; with another provider's pooler, also set
`DATABASE_URL_UNPOOLED` to the direct URL. A failed migration fails the deploy and leaves the
previous deployment live.

## 3. Environment variables (Vercel → Settings → Environment Variables, Production)

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | the production Postgres URL |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` (never reuse the development one) |
| `ROOT_DOMAIN` | `handly.com` |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | from step 4 |
| `EMAIL_DRIVER` | `resend` |
| `RESEND_API_KEY`, `EMAIL_FROM` | from step 5, e.g. `Handly <support@handly.com>` |
| `CRON_SECRET` | `openssl rand -hex 32` |
| `GEMINI_API_KEY` | optional: AI triage and drafts |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | optional: override the default models |
| `AI_DAILY_LIMIT` | optional, default 200 calls per workspace per day |
| `CUSTOM_DOMAIN_TARGET` | optional, default `custom.<ROOT_DOMAIN>` |
| `DATABASE_URL_UNPOOLED` | only with a pooler other than Neon's (step 2) |

Never set `DISABLE_RATE_LIMIT` in production. At startup the app logs a
`[config]` line for anything missing (`instrumentation.ts`).

## 4. Bot protection (Cloudflare Turnstile, free)

- [ ] dash.cloudflare.com → Turnstile → Add widget, mode "Managed".
- [ ] Hostnames: `handly.com` (Turnstile covers its subdomains). Add
      workspaces' custom domains as they are verified (up to 10 per widget on
      the free plan).
- [ ] Copy the site key and secret into `TURNSTILE_SITE_KEY` and
      `TURNSTILE_SECRET`. Without them, sign-up is unavailable in production
      by design.

## 5. Email (Resend)

- [ ] Create a Resend account and add the domain (Resend → Domains). Add the
      DNS records it shows (SPF, DKIM) at your DNS host, and wait for
      "Verified".
- [ ] Create an API key with sending access → `RESEND_API_KEY`.
- [ ] `EMAIL_FROM` must use the verified domain.

## 6. Deploy and verify

- [ ] Merge to `main` (CI must be green) and let Vercel deploy production.
- [ ] `https://handly.com/api/health` returns `{"ok":true,...}`. A 503 says
      whether the database or the configuration is the problem; the
      deployment logs' `[config]` lines say what is missing.
- [ ] Create the first platform admin, from a machine with the production
      `DATABASE_URL`:
      `npm run platform:create-admin -- --email you@handly.com --name "Your Name"`
      (prints a generated password once, or reads `PLATFORM_ADMIN_PASSWORD`).
- [ ] Sign in at `https://handly.com/admin/platform/sign-in`.
- [ ] Register a test organisation at `https://handly.com/register`: Turnstile
      appears, you land signed in on `https://<slug>.handly.com/admin`.
- [ ] Invite yourself as an agent: the email arrives, and its link signs you in.
- [ ] Sign up as a customer on the workspace: the confirmation email arrives;
      after confirming, open a ticket.
- [ ] Open a ticket as the customer and reply to it as an agent: the customer is
      emailed the receipt and the reply, and you are emailed the new ticket.
- [ ] Request a password reset: the email arrives with a link on the workspace.
- [ ] Have a lawyer read `/privacy` and `/terms`. They describe what the app does,
      but they are drafts: they name no legal entity or governing law.
- [ ] In the console, suspend and restore the test organisation; delete it
      when done.

## 7. Scheduled maintenance

`vercel.json` runs `GET /api/cron/maintenance` daily at 04:00 UTC (Vercel
sends `Authorization: Bearer $CRON_SECRET`). It re-checks every custom
domain's DNS (activating ones that now resolve, and parking ones that
stopped, so the subdomain stops redirecting to a dead address), and deletes
expired rate-limit counters, sign-in tokens and long-expired invitations.

- [ ] Vercel → Settings → Cron Jobs shows the job after the first production
      deploy. The free plan runs crons once a day, which this needs.

## Known limits

- **Uploads over about 4.5 MB fail on Vercel by default.** The app allows 10 MB
  per file and 20 MB per message, but Vercel Functions refuse request bodies
  over 4.5 MB (20 MiB is an opt-in beta). Raise the limit there, or move files
  to object storage with direct uploads ([review](project-review.md) item 2.4).
- **Custom domains need a manual step:** each one is added to the Vercel
  project and to the Turnstile widget by hand.
- **No error tracking:** errors only reach the Vercel logs.
- **No two-factor sign-in** for the platform console. Use a long, unique
  password and keep the staff list short.

The rest of the open work is in [project-review.md](project-review.md).

## Other hosts

[deploy-quickstart.md](deploy-quickstart.md) and [deploy.md](deploy.md) cover one
server with Caddy. On any host:


- Run `MIGRATE_ON_BUILD=1 npm run vercel-build` (or `npm run db:migrate`
  before `npm run build`) on deploy.
- Wildcard DNS (`*.handly.com`) to the app, and a wildcard certificate.
- For custom domains with on-demand certificates (e.g. Caddy), point its
  `ask` endpoint at `https://handly.com/api/domains/tls-check`.
- Call `/api/cron/maintenance` daily with `Authorization: Bearer $CRON_SECRET`.
- Behind a proxy, make sure `X-Forwarded-For` reaches the app: rate limits are
  per client IP.
