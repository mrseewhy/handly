# Running Handly on your own server: quick start

**Production runs on Vercel**: see [go-live.md](go-live.md). This is the
alternative, for hosting Handly yourself.

The shortest path from "I bought a domain" to a working Handly. Replace
`yourdomain.com` everywhere with your domain. For the reasoning, the options
and troubleshooting, see [deploy.md](deploy.md).

**The setup:** one small Linux server running the app, with Caddy in front
for HTTPS, plus a hosted Postgres database (Neon).

---

### Before you start
- Have accounts at: a VPS provider (Hetzner, DigitalOcean…), [Neon](https://neon.tech),
  [Resend](https://resend.com) and [Cloudflare](https://dash.cloudflare.com) (for Turnstile).

### 1. Get a server
Create an **Ubuntu 24.04** server with **2 vCPU and 4 GB RAM**. The build needs the
memory. Note its public IP address.

### 2. Point the domain at it
At your DNS provider, add:

| Type | Name | Value |
|---|---|---|
| A | `@` | your server IP |
| A | `*` | your server IP |

The `*` record gives every workspace (`acme.yourdomain.com`) its own address.
If your DNS is on Cloudflare, set both records to **DNS only** (grey cloud).

### 3. Create the production database
In Neon, create a **new project** (don't reuse your development one) and copy
its connection string. It ends in `?sslmode=require`.

### 4. Set up email and bot protection
- **Resend:** add `yourdomain.com`, create the DNS records it shows you, wait for
  "Verified", and create an API key.
- **Cloudflare Turnstile:** create a widget with hostname `yourdomain.com` and
  copy the site key and the secret key.

### 5. Install the software on the server
SSH in as root and run:

```bash
apt update && apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs git
apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

### 6. Get the app and configure it
```bash
adduser --disabled-password --gecos "" handly
su - handly
git clone https://github.com/mrseewhy/handly.git app && cd app
nano .env
```

Paste this into `.env` and fill in the values:

```
ROOT_DOMAIN=yourdomain.com
DATABASE_URL=<your Neon connection string>
BETTER_AUTH_SECRET=<output of: openssl rand -base64 32>
EMAIL_DRIVER=resend
RESEND_API_KEY=<your Resend key>
EMAIL_FROM="Handly <hello@yourdomain.com>"
TURNSTILE_SITE_KEY=<your site key>
TURNSTILE_SECRET=<your secret key>
CRON_SECRET=<output of: openssl rand -hex 32>
# Optional, turns the AI features on:
GEMINI_API_KEY=
```

Then build:

```bash
chmod 600 .env
npm ci
npm run db:migrate
npm run build
exit
```

**Never run `npm run db:seed` on this server.** It wipes every account.

### 7. Keep the app running
As root, create `/etc/systemd/system/handly.service`:

```ini
[Unit]
Description=Handly
After=network.target

[Service]
User=handly
WorkingDirectory=/home/handly/app
ExecStart=/usr/bin/npm start -- -H 127.0.0.1 -p 3000
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload && systemctl enable --now handly
```

### 8. Turn on HTTPS
Replace `/etc/caddy/Caddyfile` with the following (put your email on the second line):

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

```bash
systemctl reload caddy
```

Caddy now gets a free certificate for each address the first time someone
visits it. The app approves only your domain, existing workspaces and verified
custom domains.

### 9. Create your platform admin
```bash
su - handly -c 'cd app && npm run platform:create-admin -- --email you@yourdomain.com --name "Your Name"'
```

Save the password it prints. Sign in at `https://yourdomain.com/admin/platform`.

### 10. Schedule the daily maintenance job
It re-checks custom domains and deletes expired rows. Run `crontab -u handly -e`
as root and add this line, with your domain:

```
0 4 * * * curl -fsS -o /dev/null -H "Authorization: Bearer $(sed -n 's/^CRON_SECRET=//p' /home/handly/app/.env)" https://yourdomain.com/api/cron/maintenance
```

### 11. Check it works
- `https://yourdomain.com/api/health` returns `{"ok":true,...}`. If not,
  `journalctl -u handly | grep config` says what is missing.
- `https://yourdomain.com` shows the marketing site.
- Register an organisation at `https://yourdomain.com/register`. You land in
  `https://<name>.yourdomain.com`. The first visit to a new subdomain takes a
  few seconds while its certificate is issued.
- "Forgot password" sends a real email.

### Updating later
```bash
su - handly -c 'cd app && git pull && npm ci && npm run db:migrate && npm run build'
systemctl restart handly
```

**Before inviting real customers**, read "Before you launch" in
[deploy.md](deploy.md#11-before-you-launch). The privacy page names the live
site's providers and contact address, so edit it for your own setup.
