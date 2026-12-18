import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { organizations } from "@/lib/db/schema";
import { slugForCustomHost } from "@/lib/domains/lookup";
import { getRootDomain, hostnameOf, parseHost } from "@/lib/tenant-host";

/**
 * GET /api/domains/tls-check?domain=receipts.acme.com
 *
 * Answers "may a TLS certificate be issued for this hostname?" for servers
 * that issue certificates on demand, such as Caddy's `on_demand_tls { ask }`
 * (docs/multi-tenancy.md §14.1). 200 for the root domain, an existing
 * workspace's subdomain and an active custom domain; 404 for anything else,
 * so nobody can make the server request certificates for arbitrary names.
 *
 * Hosts that issue certificates through an API instead (Vercel, Cloudflare
 * for SaaS) do not need this: registering the domain with them is the
 * equivalent step, wired up once hosting is chosen.
 */
export async function GET(request: Request) {
  const input = new URL(request.url).searchParams.get("domain") ?? "";
  const hostname = hostnameOf(input);
  if (!hostname) return new Response("Missing domain", { status: 400 });

  const root = getRootDomain();
  const parsed = parseHost(hostname, root);

  let allowed = false;
  if (parsed.kind === "root" || parsed.kind === "www") {
    allowed = true;
  } else if (parsed.kind === "tenant") {
    const [org] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, parsed.slug))
      .limit(1);
    allowed = Boolean(org);
  } else {
    allowed = Boolean(await slugForCustomHost(hostname));
  }

  return new Response(allowed ? "ok" : "not ours", {
    status: allowed ? 200 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}
