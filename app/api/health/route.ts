import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { productionConfigProblems } from "@/lib/env-check";

/**
 * GET /api/health — for uptime monitors and post-deploy checks.
 *
 * 200 when the database answers and production configuration is complete,
 * 503 otherwise. It says which check failed, never why in detail: which
 * variables are missing is logged at startup (instrumentation.ts), not
 * published here.
 */
export async function GET() {
  let database = false;
  try {
    await db.execute(sql`select 1`);
    database = true;
  } catch {
    database = false;
  }
  const config = productionConfigProblems().length === 0;
  const ok = database && config;
  return Response.json(
    { ok, checks: { database, config } },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
