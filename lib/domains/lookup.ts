import { Pool } from "pg";

/**
 * Custom domain lookups for routing (docs/multi-tenancy.md §14.2).
 *
 * Used by proxy.ts as well as server code, so it avoids the server-only DAL
 * and talks to Postgres directly, through the app's shared pool. Results are
 * cached briefly in memory: the proxy runs on every request and must not
 * query the database each time. DOMAIN_CACHE_TTL_MS sets the lifetime
 * (default 30 s; the e2e suite uses 0 so changes apply at once).
 */

declare global {
  var __handlyPool: Pool | undefined;
}

function pool(): Pool {
  if (!global.__handlyPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set.");
    global.__handlyPool = new Pool({
      connectionString,
      ssl: connectionString.includes("sslmode=disable") ? false : { rejectUnauthorized: false },
      max: 10,
    });
  }
  return global.__handlyPool;
}

function ttlMs(): number {
  const value = Number(process.env.DOMAIN_CACHE_TTL_MS);
  return Number.isFinite(value) && value >= 0 ? value : 30_000;
}

type Entry<T> = { value: T; expires: number };
const byHost = new Map<string, Entry<string | null>>();
const bySlug = new Map<string, Entry<string | null>>();

async function cached<T>(
  map: Map<string, Entry<T>>,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const hit = map.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await load();
  const ttl = ttlMs();
  if (ttl > 0) {
    map.set(key, { value, expires: Date.now() + ttl });
    if (map.size > 5_000) map.delete(map.keys().next().value as string);
  }
  return value;
}

/** The slug of the workspace whose *active* custom domain this is, or null. */
export function slugForCustomHost(hostname: string): Promise<string | null> {
  return cached(byHost, hostname, async () => {
    const result = await pool().query<{ slug: string }>(
      `select o.slug from domains d join organizations o on o.id = d.organization_id
       where d.hostname = $1 and d.status = 'active' limit 1`,
      [hostname],
    );
    return result.rows[0]?.slug ?? null;
  });
}

/** A workspace's active custom domain (its main address), or null. */
export function activeDomainForSlug(slug: string): Promise<string | null> {
  return cached(bySlug, slug, async () => {
    const result = await pool().query<{ hostname: string }>(
      `select d.hostname from domains d join organizations o on o.id = d.organization_id
       where o.slug = $1 and d.status = 'active' limit 1`,
      [slug],
    );
    return result.rows[0]?.hostname ?? null;
  });
}

/** Forgets cached lookups in this process, after a domain is added, checked or removed. */
export function clearDomainCache(): void {
  byHost.clear();
  bySlug.clear();
}
