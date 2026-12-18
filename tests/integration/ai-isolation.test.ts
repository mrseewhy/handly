/**
 * AI reply drafts never use another workspace's support history
 * (docs/multi-tenancy.md §9).
 *
 * Drafts are grounded in similar resolved tickets found with full-text
 * search. This seeds two workspaces with near-identical tickets and checks
 * that the search, run for one workspace, only ever returns that workspace's
 * own tickets, answers and names, even where ticket ids collide.
 *
 * Runs the real search (lib/ai/similar-tickets.ts) inside a transaction that
 * is rolled back. Run with: npm run test:db
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";

import * as schema from "../../lib/db/schema.ts";
import { findSimilarResolved } from "../../lib/ai/similar-tickets.ts";
import { sslFor } from "../../lib/db/ssl.ts";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  describe("AI isolation", () => {
    it("skipped: DATABASE_URL is not set", () => {
      assert.ok(true);
    });
  });
} else {
  const client = new pg.Client({ connectionString, ssl: sslFor(connectionString) });
  const db = drizzle(client, { schema });

  const run = randomUUID().slice(0, 8);
  const orgA = `test_ai_a_${run}`;
  const orgB = `test_ai_b_${run}`;
  const people = {
    [orgA]: { customer: `test_ai_cust_a_${run}`, agent: `test_ai_agent_a_${run}` },
    [orgB]: { customer: `test_ai_cust_b_${run}`, agent: `test_ai_agent_b_${run}` },
  };

  async function makeTicket(
    org: string,
    opts: { subject: string; description: string; status: "open" | "resolved"; customerName: string },
  ): Promise<string> {
    const counter = await client.query(
      `UPDATE organizations SET next_ticket_number = next_ticket_number + 1
       WHERE id = $1 RETURNING next_ticket_number - 1 AS number`,
      [org],
    );
    const number: number = counter.rows[0].number;
    const id = `HND-${number}`;
    await client.query(
      `INSERT INTO tickets (organization_id, id, number, subject, description, status, creator_id,
                            creator_name, creator_email, sla_deadline, resolved_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'someone@example.com', now(), $9)`,
      [
        org, id, number, opts.subject, opts.description, opts.status,
        people[org].customer, opts.customerName,
        opts.status === "resolved" ? new Date() : null,
      ],
    );
    return id;
  }

  async function answer(org: string, ticketId: string, body: string, kind = "agent") {
    await client.query(
      `INSERT INTO ticket_replies (id, organization_id, ticket_id, author_id, author_name, author_role, kind, body)
       VALUES ($1,$2,$3,$4,'Agent','agent',$5,$6)`,
      [randomUUID(), org, ticketId, people[org].agent, kind, body],
    );
  }

  const asText = (value: unknown) => JSON.stringify(value);

  let askingTicket: { id: string; subject: string; description: string };

  before(async () => {
    await client.connect();
    await client.query("BEGIN");

    for (const org of [orgA, orgB]) {
      await client.query(`INSERT INTO organizations (id, slug, name) VALUES ($1,$2,$3)`, [
        org,
        org.replace(/_/g, "-"),
        `Test ${org}`,
      ]);
      await client.query(
        `INSERT INTO auth."user" (id, organization_id, name, email, role) VALUES
           ($1,$3,'Customer',$4,'customer'), ($2,$3,'Agent',$5,'agent')`,
        [people[org].customer, people[org].agent, org, `c-${org}@example.com`, `a-${org}@example.com`],
      );
    }

    // Workspace B has exactly the answer workspace A will be looking for.
    const answeredInB = await makeTicket(orgB, {
      subject: "Password reset email never arrives",
      description: "I requested a password reset email three times and it never arrives in my inbox.",
      status: "resolved",
      customerName: "Bea Bravo",
    });
    await answer(orgB, answeredInB, "WORKSPACE-B-ANSWER: we allow-listed the reset sender, request a new password reset email.");
    await answer(orgB, answeredInB, "WORKSPACE-B-INTERNAL: mail provider ticket 4471.", "internal_note");

    // Workspace A asks a near-identical question. Both workspaces start at
    // HND-1, so A's ticket has the same id as B's answered one.
    const subject = "Password reset email not arriving";
    const description = "The password reset email never arrives, even after requesting it again.";
    const id = await makeTicket(orgA, { subject, description, status: "open", customerName: "Ada Alpha" });
    askingTicket = { id, subject, description };
    assert.equal(id, answeredInB, "the test relies on colliding ticket ids");
  });

  after(async () => {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  });

  describe("similar-ticket search for reply drafts", () => {
    it("finds the answer in its own workspace (positive control)", async () => {
      const inB = await findSimilarResolved(db, orgB, {
        id: "HND-999",
        subject: askingTicket.subject,
        description: askingTicket.description,
      });
      assert.equal(inB.examples.length, 1, "the search must match, or the isolation checks prove nothing");
      assert.match(asText(inB), /WORKSPACE-B-ANSWER/);
    });

    it("returns nothing from another workspace", async () => {
      const inA = await findSimilarResolved(db, orgA, askingTicket);
      assert.deepEqual(inA.examples, []);
      assert.deepEqual(inA.names, []);
      for (const marker of ["WORKSPACE-B", "Bea Bravo", "allow-listed"]) {
        assert.equal(asText(inA).includes(marker), false, `leaked "${marker}"`);
      }
    });

    it("uses only its own workspace once it has a matching answer", async () => {
      const answeredInA = await makeTicket(orgA, {
        subject: "Reset password email missing",
        description: "Password reset email does not arrive, I checked spam as well.",
        status: "resolved",
        customerName: "Ann Alpha",
      });
      await answer(orgA, answeredInA, "WORKSPACE-A-ANSWER: the reset email now sends from our new domain.");

      const inA = await findSimilarResolved(db, orgA, askingTicket);
      assert.equal(inA.examples.length, 1);
      assert.match(asText(inA), /WORKSPACE-A-ANSWER/);
      assert.equal(asText(inA).includes("WORKSPACE-B"), false);
    });

    it("never uses internal notes, even from its own workspace", async () => {
      const inB = await findSimilarResolved(db, orgB, {
        id: "HND-999",
        subject: askingTicket.subject,
        description: askingTicket.description,
      });
      assert.equal(asText(inB).includes("WORKSPACE-B-INTERNAL"), false);
    });
  });
}
