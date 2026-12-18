/**
 * Custom domain storage (lib/domains/store.ts) against the real database,
 * inside a rolled-back transaction. docs/multi-tenancy.md §14.
 *
 * Run with: npm run test:db
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";

import * as schema from "../../lib/db/schema.ts";
import { addDomain, getDomainForOrganization, recordDomainCheck, removeDomain } from "../../lib/domains/store.ts";
import { sslFor } from "../../lib/db/ssl.ts";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  describe("custom domains", () => {
    it("skipped: DATABASE_URL is not set", () => {
      assert.ok(true);
    });
  });
} else {
  const client = new pg.Client({ connectionString, ssl: sslFor(connectionString) });
  const db = drizzle(client, { schema });
  const run = randomUUID().slice(0, 8);
  const orgA = `test_dom_a_${run}`;
  const orgB = `test_dom_b_${run}`;
  const hostname = `support.company-${run}.example`;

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

  describe("custom domain storage", () => {
    it("adds a pending domain for a workspace", async () => {
      const result = await addDomain(db, orgA, hostname);
      assert.equal(result.ok, true);
      const stored = await getDomainForOrganization(db, orgA);
      assert.equal(stored?.hostname, hostname);
      assert.equal(stored?.status, "pending");
    });

    it("never gives one hostname to two workspaces", async () => {
      // A savepoint, because the refused insert aborts the statement.
      await client.query("SAVEPOINT taken");
      const result = await addDomain(db, orgB, hostname);
      await client.query("ROLLBACK TO SAVEPOINT taken");
      assert.deepEqual(result, { ok: false, error: "That hostname is already in use by another workspace." });
      assert.equal(await getDomainForOrganization(db, orgB), null);
    });

    it("allows one custom domain per workspace", async () => {
      const result = await addDomain(db, orgA, `other.company-${run}.example`);
      assert.equal(result.ok, false);
    });

    it("activates on a passing check and falls back to pending on a failing one", async () => {
      const domain = (await getDomainForOrganization(db, orgA))!;

      const active = await recordDomainCheck(db, domain.id, { ok: true });
      assert.equal(active?.status, "active");
      assert.ok(active?.verifiedAt instanceof Date);
      assert.equal(active?.lastError, null);

      const lost = await recordDomainCheck(db, domain.id, { ok: false, error: "No CNAME record found" });
      assert.equal(lost?.status, "pending");
      assert.equal(lost?.lastError, "No CNAME record found");
    });

    it("frees the hostname when removed", async () => {
      assert.equal(await removeDomain(db, orgA), hostname);
      assert.equal(await getDomainForOrganization(db, orgA), null);
      const reused = await addDomain(db, orgB, hostname);
      assert.equal(reused.ok, true);
    });

    it("is deleted with its workspace", async () => {
      await client.query("SAVEPOINT delete_org");
      await client.query("DELETE FROM organizations WHERE id = $1", [orgB]);
      const left = await client.query("select count(*)::int n from domains where hostname = $1", [hostname]);
      await client.query("ROLLBACK TO SAVEPOINT delete_org");
      assert.equal(left.rows[0].n, 0);
    });
  });
}
