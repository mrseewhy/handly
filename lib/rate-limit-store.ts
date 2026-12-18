import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "./db/schema.ts";

/**
 * Fixed-window rate limiting in Postgres, shared by every server instance.
 *
 * In-memory counters only limit one process; on serverless hosting each
 * instance keeps its own, so the real limit grows with traffic. Postgres is
 * already there, so the counters live in the rate_limits table and one
 * INSERT … ON CONFLICT counts the hit and reads the result atomically.
 *
 * Takes the database as a parameter so the database tests can run it in a
 * rolled-back transaction; lib/rate-limit.ts calls it with the app's client.
 */

type Database = NodePgDatabase<typeof schema>;

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  /** Seconds until the window resets, for the Retry-After header/message. */
  retryAfter: number;
}

export async function hitRateLimit(
  db: Database,
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number },
): Promise<RateLimitResult> {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  const result = await db.execute<{ count: number; retry_after: number }>(sql`
    insert into rate_limits (key, count, expires_at)
    values (${key}, 1, now() + make_interval(secs => ${windowSeconds}))
    on conflict (key) do update set
      count = case when rate_limits.expires_at <= now() then 1 else rate_limits.count + 1 end,
      expires_at = case
        when rate_limits.expires_at <= now() then now() + make_interval(secs => ${windowSeconds})
        else rate_limits.expires_at
      end
    returning count, ceil(extract(epoch from (expires_at - now())))::int as retry_after
  `);
  const row = result.rows[0];
  const count = Number(row?.count ?? 1);
  return {
    ok: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfter: Math.max(0, Number(row?.retry_after ?? 0)),
  };
}

/** Deletes expired counters; run by the daily maintenance job. Returns how many went. */
export async function deleteExpiredRateLimits(db: Database): Promise<number> {
  const result = await db.execute(sql`delete from rate_limits where expires_at <= now()`);
  return result.rowCount ?? 0;
}
