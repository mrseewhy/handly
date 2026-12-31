# Running Handly on your own server: detailed guide

**Production runs on Vercel**: see [go-live.md](go-live.md). This guide is the
alternative: Handly on one server of your own, with every setting and how to
operate it afterwards. For the short version, see
[deploy-quickstart.md](deploy-quickstart.md). `yourdomain.com` stands for your domain
throughout.

Contents
1. [What production needs](#1-what-production-needs)
2. [Choosing where to host](#2-choosing-where-to-host)
3. [DNS](#3-dns)
4. [Database](#4-database)
5. [Email, bot protection and AI](#5-email-bot-protection-and-ai)
6. [Server setup](#6-server-setup)
7. [Configuration reference](#7-configuration-reference)
8. [HTTPS with Caddy](#8-https-with-caddy)
9. [First run](#9-first-run)
10. [Custom domains for workspaces](#10-custom-domains-for-workspaces)
11. [Before you launch](#11-before-you-launch)
12. [Operating it](#12-operating-it)
13. [Troubleshooting](#13-troubleshooting)

---

## 1. What production needs

Handly is one Next.js app that serves several kinds of address:

| Address | What it is | Certificate |
|---|---|---|
| `yourdomain.com` | marketing site, organisation sign-up, platform console (`/admin/platform`) | normal |
| `www.yourdomain.com` | redirects to the above | normal |
| `acme.yourdomain.com` | one workspace per organisation, created when someone registers | wildcard, or issued on first visit |
| `desk.acme.com` | a workspace's own custom domain (optional, §10) | issued on demand; can't be a wildcard |

So the hosting has to:

- send **every subdomain** of your domain to the app, keeping the original
  `Host` header. The app decides the workspace from the host (`proxy.ts`).
- issue certificates for addresses you don't know in advance: new workspaces
  and customers' custom domains.
- accept request bodies of **at least 21 MB**. Attachments (up to 20 MB per
  message) go through server actions (`next.config.ts`).
- call `/api/cron/maintenance` once a day (§9).

Rate limits are counted in Postgres (`lib/rate-limit-store.ts`), so they hold
across any number of processes. Only short-lived caches are kept in memory
(`lib/domains/lookup.ts`).

Other pieces: a Postgres database, an email provider (Resend), Cloudflare
Turnstile, and optionally a Gemini API key.

## 2. Choosing where to host

Handly runs on Vercel in production. **To host it yourself, use one VPS with
Caddy in front.** It meets every requirement above with no code changes:

- Caddy's **on-demand TLS** issues a certificate the first time an address is
  visited, after checking with the app. The app has a ready-made endpoint for
  that check: `GET /api/domains/tls-check`. It approves only your domain, existing
  workspaces and active custom domains.
- No body-size limit in front of the app.
- Cost: one small server plus Neon's free or entry tier.

The cost is that you run a server: OS updates, restarts, and a moment of
downtime on each deploy (§12).

**Compared with Vercel:** Vercel needs no server upkeep and deploys without
downtime. A VPS does better in two places:
1. Vercel Functions cap request bodies at 4.5 MB by default, so larger
   attachments fail there until the limit is raised or uploads go straight to
   storage (review item 2.4).
2. On Vercel each custom domain is added to the project by hand, because Handly
   doesn't call Vercel's domains API yet. Caddy issues those certificates by
   itself.

**Server size:** 2 vCPU and 4 GB RAM. `next build` needs well over 1 GB, and
attachments are held in memory while uploading. Ubuntu 24.04 LTS. Any
provider is fine. Pick a region close to your Neon region, because every
request queries the database.

## 3. DNS

At your registrar or DNS host:

| Type | Name | Value | Purpose |
|---|---|---|---|
| A | `@` | server IPv4 | root domain |
| A | `*` | server IPv4 | every workspace, plus `www` and `custom` |
| AAAA | `@` and `*` | server IPv6 | only if the server has IPv6 *and* it's reachable |
| (Resend's records) | | | email sending, §5 |

Notes:
- The wildcard `*` also covers `www.yourdomain.com` (redirected by the app)
  and `custom.yourdomain.com`, the hostname customers point their custom
  domains at (§10). Neither needs its own record.
- **Cloudflare DNS:** keep these records **DNS only** (grey cloud). If you
  proxy them, Cloudflare terminates TLS, and on-demand certificates for custom
  domains won't work as described here.
- A CAA record isn't required. If you add one, allow `letsencrypt.org` (and
  `pki.goog` if you want Caddy's ZeroSSL/Google fallbacks).
- Check propagation before going further: `dig +short yourdomain.com` and
  `dig +short anything.yourdomain.com` should both return the server IP.

## 4. Database

Use **Neon** (what development already uses) or any managed Postgres 15+. The
migrations rely on `ON DELETE SET NULL (column)`, which needs Postgres 15 or later.

1. Create a **separate project** for production. Never point production at
   the development database: `npm run db:seed` resets it.
2. Choose the region nearest your server.
3. Copy the connection string, which looks like
   `postgresql://user:pass@ep-xxx.region.aws.neon.tech/neondb?sslmode=require`.
   - `sslmode=require` is correct: node-postgres treats it as full certificate
     verification (`lib/db/ssl.ts`).
   - With a single long-running server, the **direct** (non-pooled) endpoint is
     fine. Use the `-pooler` endpoint if you later run several instances.
4. **Backups:** Neon keeps point-in-time history (the window depends on your
   plan). Check the retention period. Attachments are stored in the database,
   so the database backup is the file backup.

Migrations are applied with `npm run db:migrate` from the server (§9), and on
every update (§12).

## 5. Email, bot protection and AI

### Email: Resend (required)
Without it, production sends nothing. The default `log` driver only writes a
one-line notice, never the email (`lib/email/send.ts`). That means no password
resets, no email confirmation (customers can't open tickets without it), no
invitations by email and no ticket updates.

1. In Resend, **Domains → Add domain**: `yourdomain.com`. You can also use a
   subdomain such as `mail.yourdomain.com` to keep email reputation separate.
2. Add the SPF/DKIM (and optional DMARC) records it shows at your DNS host and
   wait for **Verified**.
3. Create an API key with sending access.
4. Set `EMAIL_DRIVER=resend`, `RESEND_API_KEY`, and
   `EMAIL_FROM="Handly <hello@yourdomain.com>"`. The address must be on the
   verified domain.
5. Add a DMARC record (`_dmarc` TXT, e.g. `v=DMARC1; p=none; rua=mailto:you@yourdomain.com`)
   so mailbox providers trust the mail. Tighten `p=` later.

### Bot protection: Cloudflare Turnstile (required)
Production **refuses** customer and organisation sign-up without real keys
(`lib/turnstile/`), and rejects Cloudflare's test keys.

1. Cloudflare dashboard → **Turnstile → Add widget**.
2. Hostnames: `yourdomain.com`, which covers its subdomains. When a workspace
   activates a custom domain, add that hostname too, or sign-up on it fails
   the hostname check. The free plan limits how many hostnames a widget can
   list.
3. Mode: Managed.
4. Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`.

### AI: Gemini (optional)
Set `GEMINI_API_KEY` to turn on triage and reply drafts. Leave it unset to keep
AI off. Ticket text is sent to Google when it's on; the privacy page says so, and
owners and admins can switch AI off for their workspace at `/admin/ai`. `AI_DAILY_LIMIT` caps calls per workspace per UTC day (default 200).

## 6. Server setup

Run as root on a fresh Ubuntu 24.04 server.

```bash
# Updates, and automatic security updates
apt update && apt upgrade -y
apt install -y unattended-upgrades && dpkg-reconfigure -f noninteractive unattended-upgrades

# Node.js 22 LTS. The npm scripts use --experimental-strip-types, which needs 22.6+.
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs git

# Caddy (official apt repository)
apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy

# Firewall: SSH and web only. The app listens on 127.0.0.1, never publicly.
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

SSH hardening: use key-based login, then set `PasswordAuthentication no` and
`PermitRootLogin prohibit-password` in `/etc/ssh/sshd_config`, and run
`systemctl restart ssh`.

A dedicated user for the app:

```bash
adduser --disabled-password --gecos "" handly
su - handly
git clone https://github.com/mrseewhy/handly.git app
cd app
```

Private repository: create a read-only **deploy key** (`ssh-keygen -t ed25519`
as `handly`, then add the public key under the repo's *Settings → Deploy keys*)
and clone with the `git@github.com:` URL.

## 7. Configuration reference

Create `/home/handly/app/.env` (owned by `handly`, `chmod 600`). `next start`,
`drizzle-kit` and the scripts all read it.

| Variable | Required | Value |
|---|---|---|
| `ROOT_DOMAIN` | **yes** | `yourdomain.com`, with no `https://` and no port. The app refuses to run in production without it. |
| `DATABASE_URL` | **yes** | Neon production connection string |
| `BETTER_AUTH_SECRET` | **yes** | a new value from `openssl rand -base64 32`. Never reuse the development one. Changing it signs everyone out. |
| `EMAIL_DRIVER` | **yes** | `resend` |
| `RESEND_API_KEY` | **yes** | from Resend |
| `EMAIL_FROM` | **yes** | `"Handly <hello@yourdomain.com>"` on the verified domain |
| `TURNSTILE_SITE_KEY` | **yes** | from Cloudflare |
| `TURNSTILE_SECRET` | **yes** | from Cloudflare |
| `CRON_SECRET` | **yes** | `openssl rand -hex 32`. Without it the maintenance route is a 404 and `/api/health` reports a configuration problem. |
| `GEMINI_API_KEY` | no | turns AI on |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | no | override the default models |
| `AI_DAILY_LIMIT` | no | AI calls per workspace per day (default 200) |
| `CUSTOM_DOMAIN_TARGET` | no | where custom domains CNAME to (default `custom.yourdomain.com`) |
| `DOMAIN_CACHE_TTL_MS` | no | custom-domain routing cache (default 30000) |
| `DISABLE_RATE_LIMIT` | **never** | test-only. Leave unset. |
| `NODE_ENV` | don't set | `next start` sets it. Setting it before `npm ci` skips the dev dependencies the build needs. |

`BETTER_AUTH_URL` from older setups is unused. The auth base URL comes from
the request host.

## 8. HTTPS with Caddy

The app runs on `127.0.0.1:3000`, and Caddy terminates TLS on 80/443. Caddy
passes the original `Host` header through, which the app needs. Caddy also
sets `X-Forwarded-For` to the real client IP and ignores client-supplied values
by default, so the rate limiter sees real addresses.

### Option A: on-demand certificates for everything (simplest)

```
{
	email you@yourdomain.com
	on_demand_tls {
		ask http://127.0.0.1:3000/api/domains/tls-check
	}
}

https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:3000
}
```

Every address gets its own Let's Encrypt certificate on its first visit, after
the app says yes. No DNS API access is needed.

The limit: Let's Encrypt issues about **50 new certificates per registered
domain per week**. Each new workspace subdomain counts. That's plenty at the
start. Move to option B before you expect dozens of sign-ups a week.

### Option B: wildcard for your subdomains + on-demand for custom domains

One certificate covers `yourdomain.com` and every `*.yourdomain.com`, so new
workspaces work instantly and don't use up the rate limit. Wildcards need a DNS
challenge, so Caddy needs your DNS provider's plugin and an API token. For
Cloudflare DNS:

```bash
caddy add-package github.com/caddy-dns/cloudflare   # rebuilds the caddy binary with the plugin
systemctl edit caddy
```

In the override, add a token (Cloudflare → My Profile → API Tokens, with
*Zone → DNS → Edit* permission on your zone only):

```ini
[Service]
Environment=CLOUDFLARE_API_TOKEN=your-token
```

Caddyfile:

```
{
	email you@yourdomain.com
	on_demand_tls {
		ask http://127.0.0.1:3000/api/domains/tls-check
	}
}

yourdomain.com, *.yourdomain.com {
	tls {
		dns cloudflare {env.CLOUDFLARE_API_TOKEN}
	}
	reverse_proxy 127.0.0.1:3000
}

# Customers' own domains (desk.acme.com …)
https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:3000
}
```

Then run `systemctl restart caddy` and watch `journalctl -u caddy -f` until the
certificates are obtained.

Other DNS hosts have their own `caddy-dns/<provider>` plugins. Use the matching
`dns` line.

## 9. First run

As `handly`, in `/home/handly/app`:

```bash
npm ci                 # installs everything, dev dependencies included (needed to build)
npm run db:migrate     # creates the schema in the production database
npm run build
```

**Never run `npm run db:seed` in production.** It deletes and recreates every
account, platform staff included.

The service file, `/etc/systemd/system/handly.service` (as root):

```ini
[Unit]
Description=Handly
After=network-online.target
Wants=network-online.target

[Service]
User=handly
WorkingDirectory=/home/handly/app
ExecStart=/usr/bin/npm start -- -H 127.0.0.1 -p 3000
Restart=always
RestartSec=5
# Basic hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now handly
journalctl -u handly -f            # logs
```

Create the first platform admin. Platform staff can't sign up, so this script is
the only way in:

```bash
su - handly -c 'cd app && npm run platform:create-admin -- --email you@yourdomain.com --name "Your Name"'
```

It prints a password once. You can set `PLATFORM_ADMIN_PASSWORD` instead (12+
characters). Sign in at `https://yourdomain.com/admin/platform`. Invite other
staff from the console's Staff page.

### Daily maintenance job

`GET /api/cron/maintenance` re-checks every custom domain's DNS and deletes
expired rate-limit counters, sign-in tokens and old invitations. On Vercel,
`vercel.json` schedules it. Here, use cron (`crontab -u handly -e` as root):

```
0 4 * * * curl -fsS -o /dev/null -H "Authorization: Bearer $(sed -n 's/^CRON_SECRET=//p' /home/handly/app/.env)" https://yourdomain.com/api/cron/maintenance
```

### Smoke test

```bash
curl -s https://yourdomain.com/api/health                                 # {"ok":true,...}
curl -sI https://yourdomain.com | grep -iE "^HTTP|strict-transport|x-frame"
curl -s -o /dev/null -w "%{http_code}\n" https://www.yourdomain.com       # 308 to the root
curl -s -o /dev/null -w "%{http_code}\n" https://nosuchworkspace.yourdomain.com   # 404
```

Then in a browser:
1. Register an organisation at `/register`. You're handed over to
   `https://<slug>.yourdomain.com/admin`. With option A, the first visit to a new
   subdomain pauses a few seconds for its certificate.
2. Sign up as a customer on that workspace (Turnstile appears), confirm the
   email from your inbox, and open a ticket with an attachment over 5 MB.
3. Reply as staff: the customer is emailed. Test "Forgot password". Invite a teammate.
4. In the platform console, check that the organisation is listed.

## 10. Custom domains for workspaces

Optional per workspace (`docs/multi-tenancy.md` §14).

1. The owner opens **Custom domain** in the workspace admin and enters e.g.
   `desk.acme.com`. It must be a subdomain, not their apex.
2. They create `CNAME desk.acme.com → custom.yourdomain.com` at their DNS host.
3. They press **Check** in Handly, or wait for the daily job. When the record is
   seen, the domain becomes **active**, and `acme.yourdomain.com` redirects to it.
4. The first visit to `desk.acme.com` makes Caddy ask the app, which approves it,
   and the certificate is issued.
5. Add `desk.acme.com` to the Turnstile widget's hostnames (§5).

The daily maintenance job (§9) re-checks every domain. One whose CNAME has gone
returns to **pending**, and the workspace's subdomain works again without the
redirect.

## 11. Before you launch

The deployment works without these, but don't invite real customers until you
decide on them (see `docs/project-review.md`):

- **Privacy policy and terms:** `/privacy` and `/terms` exist and are linked from
  sign-up, but they describe the live site. Replace Vercel with your VPS
  provider in the list of processors, change the contact address
  (`lib/legal.ts`), and have a lawyer read both: they name no legal entity or
  governing law.
- **Error tracking:** add Sentry or similar. Today errors only reach
  `journalctl`.
- **Platform console:** there's no two-factor login yet. Use a long, unique
  password, and keep the staff list short.

## 12. Operating it

### Deploying an update

```bash
su - handly -c 'cd app && git pull && npm ci && npm run db:migrate && npm run build'
systemctl restart handly
```

The site is down for the few seconds of the restart. The build runs while the
old version still serves. Migrations run before the new code starts, so keep
them backward-compatible (add columns first, drop them in a later release).
Merge to `main` only when CI is green.

To roll back, check out the previous commit, rebuild and restart. A migration
can't be undone automatically, so restore from Neon's point-in-time history if one
went wrong.

### Monitoring
- An uptime check (UptimeRobot, Better Stack…) on `https://yourdomain.com/api/health`,
  which answers 503 when the database or the configuration is broken.
- `journalctl -u handly --since "1 hour ago"` for app logs, and
  `journalctl -u caddy` for certificates and proxying.
- Disk: `df -h`. Logs are rotated by journald. Database storage is shown in the
  Neon console. Watch it, since attachments live there.

### Backups and secrets
- Database: Neon point-in-time restore. Also take a periodic `pg_dump` off-site
  if your plan's history window is short.
- Keep `.env` in a password manager. Losing `BETTER_AUTH_SECRET` signs everyone
  out, which is recoverable. Losing the database is not.

### Scaling later
One server handles a lot of support traffic. Rate limits are already shared
through Postgres. Before running more than one app instance, put attachments in
object storage and switch to Neon's pooled endpoint (review items 2.4 and 3.7).

## 13. Troubleshooting

| Symptom | Likely cause |
|---|---|
| App won't start: "ROOT_DOMAIN is not set" | `.env` missing or not in `/home/handly/app` |
| `/api/health` returns 503 | `checks` says whether it is the database or the configuration; the app log's `[config]` lines name what is missing |
| Every page is 404 | `ROOT_DOMAIN` doesn't match the domain in the browser (no `https://`, no port, no `www`) |
| Browser certificate error on a new workspace | DNS `*` record missing or still propagating; with option A, Let's Encrypt rate limit (see `journalctl -u caddy`) |
| Certificate error on a custom domain | domain not **active** in Handly yet, or the CNAME isn't pointing at `custom.yourdomain.com` |
| Sign-up says the bot check failed | Turnstile keys unset or test keys; hostname not in the widget's list |
| No emails arrive | `EMAIL_DRIVER` isn't `resend`, `EMAIL_FROM` isn't on a verified domain, or the API key is wrong; search the app log for `[email]` |
| "Too many attempts" for everyone | the app isn't receiving the client IP: make sure traffic goes through Caddy, not directly to port 3000 |
| Uploads over a few MB fail | something in front of Caddy limits body size (e.g. a CDN or proxy you added) |
| `npm run build` killed | out of memory: use a 4 GB server or add swap |
| `drizzle-kit` can't connect | `DATABASE_URL` wrong in `.env`, or Neon project suspended/asleep |
