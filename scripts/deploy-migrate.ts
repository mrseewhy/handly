/**
 * Applies database migrations during a production deploy.
 *
 * Vercel runs `npm run vercel-build` (migrations, then `next build`). This
 * script migrates only when VERCEL_ENV is "production", or when
 * MIGRATE_ON_BUILD=1 is set for another host, so preview deployments never
 * touch the production database. Locally, `npm run db:migrate` is still the
 * way to migrate.
 *
 * Safety:
 * - A Postgres advisory lock makes concurrent deploys take turns. It needs a
 *   direct connection, not a pooled one (lib/db/direct-url.ts).
 * - A database that still has the pre-multi-tenancy schema (tickets but no
 *   organizations) is refused with instructions instead of half-migrated:
 *   the baseline migration only applies to an empty database
 *   (docs/go-live.md).
 * - Each migration runs in a transaction; a failure fails the deploy, and
 *   the previous deployment stays live.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { directDatabaseUrl } from "../lib/db/direct-url.ts";
import { sslFor } from "../lib/db/ssl.ts";

const LOCK_ID = 7_202_612; // any constant shared by every deploy of this app

const shouldMigrate = process.env.VERCEL_ENV === "production" || process.env.MIGRATE_ON_BUILD === "1";
if (!shouldMigrate) {
  console.log(`[deploy-migrate] skipped (VERCEL_ENV=${process.env.VERCEL_ENV ?? "unset"}): migrations run on production deploys only.`);
  process.exit(0);
}

const url = directDatabaseUrl();
if (!url) {
  console.error("[deploy-migrate] DATABASE_URL is not set for this deployment.");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url, ssl: sslFor(url) });
await client.connect();
try {
  await client.query("select pg_advisory_lock($1)", [LOCK_ID]);

  const legacy = await client.query<{ tickets: string | null; organizations: string | null }>(
    `select to_regclass('public.tickets') as tickets, to_regclass('public.organizations') as organizations`,
  );
  const { tickets, organizations } = legacy.rows[0];
  if (tickets && !organizations) {
    console.error(
      "[deploy-migrate] This database has the single-tenant schema from before multi-tenancy.\n" +
        "The multi-tenant baseline only applies to an empty database. Reset it first\n" +
        "(see docs/go-live.md, 'Database'), then deploy again. Nothing was changed.",
    );
    process.exitCode = 1;
  } else {
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    console.log("[deploy-migrate] database is up to date.");
  }
} finally {
  await client.query("select pg_advisory_unlock($1)", [LOCK_ID]).catch(() => {});
  await client.end();
}
