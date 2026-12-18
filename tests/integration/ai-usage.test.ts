/**
 * Per-workspace AI usage and its daily limit (docs/multi-tenancy.md §9.2).
 *
 * Runs lib/ai/usage.ts against the real database inside a rolled-back
 * transaction. Run with: npm run test:db
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";

import * as schema from "../../lib/db/schema.ts";
import { getAiUsageToday, reserveAiCall } from "../../lib/ai/usage.ts";
import { sslFor } from "../../lib/db/ssl.ts";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  describe("AI usage", () => {
    it("skipped: DATABASE_URL is not set", () => {
      assert.ok(true);
    });
  });
} else {
  const client = new pg.Client({ connectionString, ssl: sslFor(connectionString) });
  const db = drizzle(client, { schema });

  const run = randomUUID().slice(0, 8);
  const orgA = `test_usage_a_${run}`;
  const orgB = `test_usage_b_${run}`;
  const today = new Date("2026-12-18T10:00:00Z");
  const tomorrow = new Date("2026-12-19T00:00:01Z");

  before(async () => {
    await client.connect();
    await client.query("BEGIN");
    for (const org of [orgA, orgB]) {
      await client.query(`INSERT INTO organizations (id, slug, name) VALUES ($1,$2,$3)`, [
        org,
        org.replace(/_/g, "-"),
        `Test ${org}`,
      ]);
    }
  });

  after(async () => {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  });

  describe("daily AI allowance", () => {
    it("allows calls up to the limit, then refuses without counting", async () => {
      const results: boolean[] = [];
      for (let i = 0; i < 5; i++) {
        results.push(await reserveAiCall(db, orgA, i % 2 ? "draft" : "triage", { limit: 3, now: today }));
      }
      assert.deepEqual(results, [true, true, true, false, false]);

      const usage = await getAiUsageToday(db, orgA, { limit: 3, now: today });
      assert.deepEqual(usage, { calls: 3, triageCalls: 2, draftCalls: 1, limit: 3 });
    });

    it("keeps each workspace's allowance separate", async () => {
      assert.equal(await reserveAiCall(db, orgB, "draft", { limit: 3, now: today }), true);
      const b = await getAiUsageToday(db, orgB, { limit: 3, now: today });
      assert.equal(b.calls, 1);
      // A is still at its limit.
      assert.equal(await reserveAiCall(db, orgA, "draft", { limit: 3, now: today }), false);
    });

    it("starts again the next UTC day", async () => {
      assert.equal(await reserveAiCall(db, orgA, "triage", { limit: 3, now: tomorrow }), true);
      const next = await getAiUsageToday(db, orgA, { limit: 3, now: tomorrow });
      assert.equal(next.calls, 1);
    });

    it("reports zero for a workspace that has not used AI", async () => {
      const usage = await getAiUsageToday(db, orgB, { limit: 3, now: tomorrow });
      assert.deepEqual(usage, { calls: 0, triageCalls: 0, draftCalls: 0, limit: 3 });
    });
  });
}
