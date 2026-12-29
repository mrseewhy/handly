/**
 * The shared rate limiter and the daily maintenance job against the real
 * database, inside a rolled-back transaction. Run with: npm run test:db
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";

import * as schema from "../../lib/db/schema.ts";
import { sslFor } from "../../lib/db/ssl.ts";
import { hitRateLimit } from "../../lib/rate-limit-store.ts";
import { runMaintenance } from "../../lib/maintenance.ts";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  describe("production readiness", () => {
    it("skipped: DATABASE_URL is not set", () => {
      assert.ok(true);
    });
  });
} else {
  const client = new pg.Client({ connectionString, ssl: sslFor(connectionString) });
  const db = drizzle(client, { schema });
  const run = randomUUID().slice(0, 8);
  const org = `test_prod_${run}`;

  before(async () => {
    await client.connect();
    await client.query("BEGIN");
    await client.query(`INSERT INTO organizations (id, slug, name) VALUES ($1,$2,'Test')`, [org, org.replace(/_/g, "-")]);
  });

  after(async () => {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  });

  describe("shared rate limiter", () => {
    it("counts hits in Postgres and refuses past the limit", async () => {
      const key = `test:${run}:signin`;
      const results = [];
      for (let i = 0; i < 4; i++) results.push(await hitRateLimit(db, key, { limit: 3, windowMs: 60_000 }));
      assert.deepEqual(results.map((r) => r.ok), [true, true, true, false]);
      assert.deepEqual(results.map((r) => r.remaining), [2, 1, 0, 0]);
      assert.ok(results[3].retryAfter > 0 && results[3].retryAfter <= 60);
    });

    it("keeps keys apart", async () => {
      const other = await hitRateLimit(db, `test:${run}:other`, { limit: 3, windowMs: 60_000 });
      assert.equal(other.ok, true);
      assert.equal(other.remaining, 2);
    });

    it("starts a new window once the old one has expired", async () => {
      const key = `test:${run}:expired`;
      await hitRateLimit(db, key, { limit: 1, windowMs: 60_000 });
      assert.equal((await hitRateLimit(db, key, { limit: 1, windowMs: 60_000 })).ok, false);
      await client.query(`UPDATE rate_limits SET expires_at = now() - interval '1 second' WHERE key = $1`, [key]);
      const fresh = await hitRateLimit(db, key, { limit: 1, windowMs: 60_000 });
      assert.equal(fresh.ok, true);
    });
  });

  describe("daily maintenance", () => {
    const target = "custom.handly.com";
    const liveHost = `live.${run}.example`;
    const deadHost = `dead.${run}.example`;

    it("activates domains whose DNS now points at Handly and parks ones that stopped", async () => {
      await client.query(`INSERT INTO domains (id, organization_id, hostname, status) VALUES ($1,$2,$3,'pending')`, [randomUUID(), org, liveHost]);
      const otherOrg = `${org}_b`;
      await client.query(`INSERT INTO organizations (id, slug, name) VALUES ($1,$2,'Test B')`, [otherOrg, otherOrg.replace(/_/g, "-")]);
      await client.query(`INSERT INTO domains (id, organization_id, hostname, status, verified_at) VALUES ($1,$2,$3,'active', now())`, [randomUUID(), otherOrg, deadHost]);

      // A fake resolver: only liveHost points at Handly.
      const resolveCname = async (hostname: string) => {
        if (hostname === liveHost) return [target];
        throw Object.assign(new Error("ENODATA"), { code: "ENODATA" });
      };

      const report = await runMaintenance(db, { cnameTarget: target, resolveCname });
      assert.ok(report.domainsActivated.includes(liveHost));
      assert.ok(report.domainsDeactivated.includes(deadHost));
      assert.ok(report.changedOrganizationIds.includes(org));
      assert.ok(report.changedOrganizationIds.includes(otherOrg));

      const statuses = await client.query(`select hostname, status from domains where hostname in ($1,$2) order by hostname`, [deadHost, liveHost]);
      assert.deepEqual(statuses.rows, [
        { hostname: deadHost, status: "pending" },
        { hostname: liveHost, status: "active" },
      ]);
    });

    it("deletes expired counters, tokens and long-expired invitations, keeping live ones", async () => {
      await client.query(`INSERT INTO rate_limits (key, count, expires_at) VALUES ($1, 1, now() - interval '1 minute'), ($2, 1, now() + interval '1 hour')`, [`old:${run}`, `live:${run}`]);
      await client.query(`INSERT INTO auth.verification (id, identifier, value, expires_at) VALUES ($1,'old','x', now() - interval '1 minute'), ($2,'live','x', now() + interval '1 hour')`, [`v-old-${run}`, `v-live-${run}`]);
      await client.query(
        `INSERT INTO invitations (id, organization_id, email, role, token_hash, expires_at) VALUES
           ($1,$3,'old@example.com','agent',$4, now() - interval '40 days'),
           ($2,$3,'recent@example.com','agent',$5, now() - interval '1 day')`,
        [`i-old-${run}`, `i-recent-${run}`, org, `h-old-${run}`, `h-recent-${run}`],
      );

      await runMaintenance(db, { cnameTarget: target, resolveCname: async () => [] });

      const left = async (sql: string, params: string[]) => (await client.query(sql, params)).rows.map((r) => Object.values(r)[0]);
      assert.deepEqual(await left(`select key from rate_limits where key in ($1,$2)`, [`old:${run}`, `live:${run}`]), [`live:${run}`]);
      assert.deepEqual(await left(`select id from auth.verification where id in ($1,$2)`, [`v-old-${run}`, `v-live-${run}`]), [`v-live-${run}`]);
      assert.deepEqual(await left(`select id from invitations where id in ($1,$2)`, [`i-old-${run}`, `i-recent-${run}`]), [`i-recent-${run}`]);
    });
  });
}
