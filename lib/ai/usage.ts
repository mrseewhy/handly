import { and, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { aiUsage } from "../db/schema.ts";
import type * as schema from "../db/schema.ts";

/**
 * Per-workspace AI usage and its daily limit (docs/multi-tenancy.md §9.2).
 *
 * Every workspace shares one model API key, so each model call first takes a
 * slot from its workspace's daily allowance. Counting and checking happen in
 * one INSERT … ON CONFLICT statement, so concurrent requests can never push a
 * workspace past its limit.
 *
 * Takes the database as a parameter so the database tests can run it inside
 * their rolled-back transaction.
 */

type Database = NodePgDatabase<typeof schema>;

export type AiCallKind = "triage" | "draft";

export const DEFAULT_DAILY_AI_LIMIT = 200;

/**
 * Calls allowed per workspace per UTC day: AI_DAILY_LIMIT when it is a
 * positive whole number, otherwise the default.
 */
export function dailyAiLimit(value: string | undefined = process.env.AI_DAILY_LIMIT): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_DAILY_AI_LIMIT;
}

/** The UTC day a moment falls on, as stored in ai_usage.day ("2026-12-18"). */
export function usageDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Takes one slot of today's allowance for `kind`. Returns true when the call
 * may go ahead (and has been counted), false when the workspace has reached
 * its limit (and nothing was counted).
 */
export async function reserveAiCall(
  db: Database,
  organizationId: string,
  kind: AiCallKind,
  options: { limit?: number; now?: Date } = {},
): Promise<boolean> {
  const limit = options.limit ?? dailyAiLimit();
  const day = usageDay(options.now);
  const triage = kind === "triage" ? 1 : 0;
  const draft = kind === "draft" ? 1 : 0;

  const result = await db.execute(sql`
    insert into ai_usage (organization_id, day, calls, triage_calls, draft_calls, updated_at)
    values (${organizationId}, ${day}, 1, ${triage}, ${draft}, now())
    on conflict (organization_id, day) do update
      set calls = ai_usage.calls + 1,
          triage_calls = ai_usage.triage_calls + excluded.triage_calls,
          draft_calls = ai_usage.draft_calls + excluded.draft_calls,
          updated_at = now()
      where ai_usage.calls < ${limit}
    returning calls
  `);
  return result.rows.length > 0;
}

export interface AiUsageToday {
  calls: number;
  triageCalls: number;
  draftCalls: number;
  limit: number;
}

/** Today's usage for a workspace (zeros when it has not used AI today). */
export async function getAiUsageToday(
  db: Database,
  organizationId: string,
  options: { limit?: number; now?: Date } = {},
): Promise<AiUsageToday> {
  const [row] = await db
    .select({
      calls: aiUsage.calls,
      triageCalls: aiUsage.triageCalls,
      draftCalls: aiUsage.draftCalls,
    })
    .from(aiUsage)
    .where(and(eq(aiUsage.organizationId, organizationId), eq(aiUsage.day, usageDay(options.now))))
    .limit(1);

  return {
    calls: row?.calls ?? 0,
    triageCalls: row?.triageCalls ?? 0,
    draftCalls: row?.draftCalls ?? 0,
    limit: options.limit ?? dailyAiLimit(),
  };
}
