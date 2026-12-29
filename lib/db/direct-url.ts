/**
 * The connection string for work that needs one real Postgres session, such
 * as migrations.
 *
 * A transaction pooler (Neon's `-pooler` host) may run each statement on a
 * different server session, so the advisory lock that makes deploys take turns
 * could be taken on one session and released on another. Migrations connect
 * directly instead:
 *   1. DATABASE_URL_UNPOOLED when set (Neon's Vercel integration provides it);
 *   2. otherwise DATABASE_URL, with Neon's `-pooler` host suffix removed.
 * Other providers' URLs are returned unchanged: if DATABASE_URL points at
 * their pooler, set DATABASE_URL_UNPOOLED.
 *
 * Pure module. The string is edited in place, not re-serialised, so
 * credentials and options stay exactly as given.
 */
export function directDatabaseUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  const unpooled = env.DATABASE_URL_UNPOOLED?.trim();
  if (unpooled) return unpooled;
  return env.DATABASE_URL?.trim().replace(/(@[^@/?]+)-pooler(\.[a-z0-9.-]+\.neon\.tech)(?=[:/?]|$)/i, "$1$2");
}
