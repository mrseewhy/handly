/**
 * Integration tests against the real database.
 *
 * Unlike the unit tests these DO touch Postgres, because the rules worth
 * protecting here are enforced by SQL: workspace isolation through composite
 * foreign keys, per-workspace ticket numbers, per-workspace email uniqueness,
 * and attachment visibility. Everything runs inside a transaction that is
 * rolled back, so the demo data is never modified.
 *
 * The tests create their own two workspaces ("A" and "B") with their own
 * users, so they do not depend on what the seed contains.
 *
 * Run with: npm run test:db
 *
 * Requires DATABASE_URL. Skips cleanly when it is absent (e.g. CI without a DB).
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { sslFor } from "../../lib/db/ssl.ts";

const connectionString = process.env.DATABASE_URL;

/** Postgres error codes asserted below. */
const FOREIGN_KEY_VIOLATION = "23503";
const UNIQUE_VIOLATION = "23505";

if (!connectionString) {
  describe("database integration", () => {
    it("skipped: DATABASE_URL is not set", () => {
      assert.ok(true);
    });
  });
} else {
  const client = new pg.Client({
    connectionString,
    ssl: sslFor(connectionString),
  });

  const run = randomUUID().slice(0, 8);
  const orgA = `test_org_a_${run}`;
  const orgB = `test_org_b_${run}`;
  const adminA = `test_admin_a_${run}`;
  const customerA = `test_customer_a_${run}`;
  const otherCustomerA = `test_customer_a2_${run}`;
  const adminB = `test_admin_b_${run}`;
  const customerB = `test_customer_b_${run}`;

  async function addOrg(id: string) {
    await client.query(
      `INSERT INTO organizations (id, slug, name) VALUES ($1, $2, $3)`,
      [id, id.replace(/_/g, "-"), `Test ${id}`],
    );
  }

  async function addUser(id: string, org: string | null, role: string, email = `${id}@example.com`) {
    await client.query(
      `INSERT INTO auth."user" (id, organization_id, name, email, role) VALUES ($1,$2,$3,$4,$5)`,
      [id, org, `User ${id}`, email, role],
    );
  }

  before(async () => {
    await client.connect();
    // Never let a failed run leave rows behind.
    await client.query("BEGIN");

    await addOrg(orgA);
    await addOrg(orgB);
    await addUser(adminA, orgA, "admin");
    await addUser(customerA, orgA, "customer");
    await addUser(otherCustomerA, orgA, "customer");
    await addUser(adminB, orgB, "admin");
    await addUser(customerB, orgB, "customer");
  });

  after(async () => {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  });

  /**
   * Runs a statement that must fail with `code`. A savepoint keeps the error
   * from aborting the surrounding test transaction.
   */
  async function expectViolation(code: string, text: string, params: unknown[]) {
    await client.query("SAVEPOINT expect_violation");
    try {
      await client.query(text, params);
      assert.fail(`expected error ${code}, but the statement succeeded`);
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      assert.equal((error as { code?: string }).code, code, String(error));
    } finally {
      await client.query("ROLLBACK TO SAVEPOINT expect_violation");
    }
  }

  /**
   * Creates a ticket in `org` for `owner` the way createTicket does: take the
   * workspace's next number, then insert HND-<number>. Returns the display id.
   */
  async function makeTicket(org: string, owner: string | null, subject = "Test ticket"): Promise<string> {
    const counter = await client.query(
      `UPDATE organizations SET next_ticket_number = next_ticket_number + 1
       WHERE id = $1 RETURNING next_ticket_number - 1 AS number`,
      [org],
    );
    const number: number = counter.rows[0].number;
    const displayId = `HND-${number}`;
    await client.query(
      `INSERT INTO tickets
        (organization_id, id, number, subject, description, status, priority, category,
         creator_id, creator_name, creator_email, sla_deadline, preview,
         unread_for_customer, unread_for_admin)
       VALUES ($1,$2,$3,$4,'Body of the test ticket.','open','medium','other',$5,
               'Test User','test@example.com', now() + interval '24 hours',
               'Body of the test ticket.', false, true)`,
      [org, displayId, number, subject, owner],
    );
    return displayId;
  }

  async function addReply(org: string, ticketId: string, authorId: string, kind: string) {
    const id = randomUUID();
    await client.query(
      `INSERT INTO ticket_replies (id,organization_id,ticket_id,author_id,author_name,author_role,kind,body)
       VALUES ($1,$2,$3,$4,'Someone','admin',$5,'body')`,
      [id, org, ticketId, authorId, kind],
    );
    return id;
  }

  describe("ticket numbers", () => {
    it("start at HND-1 in every workspace", async () => {
      assert.equal(await makeTicket(orgA, customerA), "HND-1");
      assert.equal(await makeTicket(orgB, customerB), "HND-1");
      assert.equal(await makeTicket(orgA, customerA), "HND-2");
    });

    it("never repeat within a workspace", async () => {
      await expectViolation(
        UNIQUE_VIOLATION,
        `INSERT INTO tickets (organization_id,id,number,subject,description,creator_name,creator_email,sla_deadline)
         VALUES ($1,'HND-dup',1,'s','d','n','e',now())`,
        [orgA],
      );
    });
  });

  describe("workspace isolation (composite foreign keys)", () => {
    it("refuses a ticket assigned to another workspace's agent", async () => {
      const ticketId = await makeTicket(orgA, customerA);
      await expectViolation(
        FOREIGN_KEY_VIOLATION,
        "UPDATE tickets SET assignee_id=$1 WHERE organization_id=$2 AND id=$3",
        [adminB, orgA, ticketId],
      );
      // The same workspace's agent is fine.
      await client.query(
        "UPDATE tickets SET assignee_id=$1 WHERE organization_id=$2 AND id=$3",
        [adminA, orgA, ticketId],
      );
    });

    it("refuses a ticket created for another workspace's customer", async () => {
      await expectViolation(
        FOREIGN_KEY_VIOLATION,
        `INSERT INTO tickets (organization_id,id,number,subject,description,creator_id,creator_name,creator_email,sla_deadline)
         VALUES ($1,'HND-9001',9001,'s','d',$2,'n','e',now())`,
        [orgA, customerB],
      );
    });

    it("refuses a reply filed under another workspace's ticket", async () => {
      // A number only B has: both workspaces count from HND-1, so a plain
      // makeTicket id could exist in A as well.
      const ticketInB = "HND-5000";
      await client.query(
        `INSERT INTO tickets (organization_id,id,number,subject,description,creator_name,creator_email,sla_deadline)
         VALUES ($1,$2,5000,'s','d','n','e',now())`,
        [orgB, ticketInB],
      );
      // Workspace A claims B's ticket id: (A, HND-5000) does not exist.
      await expectViolation(
        FOREIGN_KEY_VIOLATION,
        `INSERT INTO ticket_replies (id,organization_id,ticket_id,author_name,author_role,kind,body)
         VALUES ($1,$2,$3,'x','admin','agent','hi')`,
        [randomUUID(), orgA, ticketInB],
      );
    });

    it("refuses a notification for another workspace's user", async () => {
      await expectViolation(
        FOREIGN_KEY_VIOLATION,
        `INSERT INTO notifications (id,organization_id,user_id,title,body,href)
         VALUES ($1,$2,$3,'t','b','/x')`,
        [randomUUID(), orgA, customerB],
      );
    });

    it("refuses an attachment on another workspace's reply", async () => {
      const ticketA = await makeTicket(orgA, customerA);
      const ticketB = await makeTicket(orgB, customerB);
      const replyB = await addReply(orgB, ticketB, adminB, "agent");
      await expectViolation(
        FOREIGN_KEY_VIOLATION,
        `INSERT INTO attachments (id,organization_id,ticket_id,reply_id,file_name,content_type,size,checksum,data)
         VALUES ($1,$2,$3,$4,'f','text/plain',1,'c','\\x00')`,
        [randomUUID(), orgA, ticketA, replyB],
      );
    });

    it("deletes everything a workspace owns when the workspace is deleted", async () => {
      const ticketId = await makeTicket(orgB, customerB);
      await addReply(orgB, ticketId, adminB, "agent");
      await client.query(
        `INSERT INTO notifications (id,organization_id,user_id,title,body,href) VALUES ($1,$2,$3,'t','b','/x')`,
        [randomUUID(), orgB, customerB],
      );

      await client.query("SAVEPOINT delete_org");
      await client.query("DELETE FROM organizations WHERE id=$1", [orgB]);

      const left = await client.query(
        `select
           (select count(*) from tickets where organization_id=$1)::int as tickets,
           (select count(*) from ticket_replies where organization_id=$1)::int as replies,
           (select count(*) from notifications where organization_id=$1)::int as notifications,
           (select count(*) from auth."user" where organization_id=$1)::int as users`,
        [orgB],
      );
      await client.query("ROLLBACK TO SAVEPOINT delete_org");
      assert.deepEqual(left.rows[0], { tickets: 0, replies: 0, notifications: 0, users: 0 });
    });
  });

  describe("accounts", () => {
    it("allow the same email in two workspaces, but not twice in one", async () => {
      const email = `shared-${run}@example.com`;
      await addUser(`test_shared_a_${run}`, orgA, "customer", email);
      await addUser(`test_shared_b_${run}`, orgB, "customer", email);

      await expectViolation(
        UNIQUE_VIOLATION,
        `INSERT INTO auth."user" (id, organization_id, name, email) VALUES ($1,$2,'Dup',$3)`,
        [`test_shared_a2_${run}`, orgA, email],
      );
    });

    it("keep platform staff emails unique too (no workspace)", async () => {
      const email = `staff-${run}@example.com`;
      await addUser(`test_staff_${run}`, null, "platform_admin", email);
      await expectViolation(
        UNIQUE_VIOLATION,
        `INSERT INTO auth."user" (id, organization_id, name, email) VALUES ($1,NULL,'Dup',$2)`,
        [`test_staff2_${run}`, email],
      );
    });

    it("keep a customer's tickets, with their snapshot, when the account is deleted", async () => {
      const leaving = `test_leaving_${run}`;
      await addUser(leaving, orgA, "customer");
      const ticketId = await makeTicket(orgA, leaving);

      await client.query(`DELETE FROM auth."user" WHERE id=$1`, [leaving]);

      const row = await client.query(
        "select organization_id, creator_id, creator_name from tickets where organization_id=$1 and id=$2",
        [orgA, ticketId],
      );
      assert.equal(row.rowCount, 1, "the ticket must survive its creator");
      assert.equal(row.rows[0].creator_id, null);
      // ON DELETE SET NULL ("creator_id") clears only the user column.
      assert.equal(row.rows[0].organization_id, orgA);
      assert.equal(row.rows[0].creator_name, "Test User");
    });
  });

  describe("visibility within a workspace", () => {
    it("only lists a ticket for its creator", async () => {
      const id = await makeTicket(orgA, customerA);
      const count = async (creator: string) =>
        (
          await client.query(
            "select count(*)::int n from tickets where organization_id=$1 and id=$2 and creator_id=$3",
            [orgA, id, creator],
          )
        ).rows[0].n;
      assert.equal(await count(customerA), 1);
      assert.equal(await count(otherCustomerA), 0);
    });

    it("hides internal notes from customers", async () => {
      const id = await makeTicket(orgA, customerA);
      await addReply(orgA, id, adminA, "internal_note");

      // The customer-facing filter the DAL applies.
      const asCustomer = await client.query(
        "select count(*)::int n from ticket_replies where organization_id=$1 and ticket_id=$2 and kind <> 'internal_note'",
        [orgA, id],
      );
      const asAdmin = await client.query(
        "select count(*)::int n from ticket_replies where organization_id=$1 and ticket_id=$2",
        [orgA, id],
      );
      assert.equal(asCustomer.rows[0].n, 0);
      assert.equal(asAdmin.rows[0].n, 1);
    });
  });

  describe("attachments", () => {
    const bytes = Buffer.from("attachment body");

    async function attach(ticketId: string, replyId: string | null) {
      const id = randomUUID();
      await client.query(
        `INSERT INTO attachments
          (id,organization_id,ticket_id,reply_id,uploader_id,file_name,content_type,size,checksum,data)
         VALUES ($1,$2,$3,$4,$5,'log.txt','text/plain',$6,'test-checksum',$7)`,
        [id, orgA, ticketId, replyId, customerA, bytes.length, bytes],
      );
      return id;
    }

    it("round-trips bytes through bytea", async () => {
      const ticketId = await makeTicket(orgA, customerA);
      const id = await attach(ticketId, null);
      const row = await client.query(
        "select data, size, content_type from attachments where id=$1",
        [id],
      );
      assert.deepEqual(Buffer.from(row.rows[0].data), bytes);
      assert.equal(row.rows[0].size, bytes.length);
      assert.equal(row.rows[0].content_type, "text/plain");
    });

    it("keeps internal-note files out of the customer view", async () => {
      const ticketId = await makeTicket(orgA, customerA);
      const replyId = await addReply(orgA, ticketId, adminA, "internal_note");
      await attach(ticketId, replyId);

      // Mirrors the DAL's customer predicate.
      const visible = await client.query(
        `select count(*)::int n from attachments a
         left join ticket_replies r on r.id = a.reply_id
         where a.organization_id = $1 and a.ticket_id = $2
           and (a.reply_id is null or r.kind <> 'internal_note')`,
        [orgA, ticketId],
      );
      assert.equal(visible.rows[0].n, 0);
    });

    it("cascades deletes with the ticket", async () => {
      const ticketId = await makeTicket(orgA, customerA);
      await attach(ticketId, null);
      await client.query("DELETE FROM tickets WHERE organization_id=$1 AND id=$2", [orgA, ticketId]);
      const left = await client.query(
        "select count(*)::int n from attachments where organization_id=$1 and ticket_id=$2",
        [orgA, ticketId],
      );
      assert.equal(left.rows[0].n, 0);
    });
  });

  describe("notifications", () => {
    it("clears a new-ticket alert once that ticket is answered", async () => {
      const answered = await makeTicket(orgA, customerA);
      const stillWaiting = await makeTicket(orgA, customerA);

      // Every admin alert kind for the answered ticket, to prove all of them clear.
      const titles = ["New high ticket", "Customer replied on", "You were assigned"];
      for (const ticketId of [answered, stillWaiting]) {
        for (const title of titles) {
          await client.query(
            `INSERT INTO notifications (id,organization_id,user_id,title,body,href,tone,read,created_at)
             VALUES ($1,$2,$3,$4,'body',$5,'info',false,now())`,
            [randomUUID(), orgA, adminA, `${title} ${ticketId}`, `/admin/tickets/${ticketId}`],
          );
        }
      }

      // The exact predicate replyToTicket uses for the first agent reply.
      await client.query(
        `UPDATE notifications SET read=true
         WHERE read=false AND user_id=$1 AND href LIKE $2`,
        [adminA, `%/admin/tickets/${answered}`],
      );

      const rows = await client.query(
        `SELECT href, read FROM notifications WHERE user_id=$1 AND href IN ($2,$3)`,
        [adminA, `/admin/tickets/${answered}`, `/admin/tickets/${stillWaiting}`],
      );
      const forAnswered = rows.rows.filter((r) => r.href.endsWith(answered));
      const forWaiting = rows.rows.filter((r) => r.href.endsWith(stillWaiting));
      assert.equal(forAnswered.length, titles.length);
      assert.ok(forAnswered.every((r) => r.read), "all alerts for the answered ticket clear");
      assert.ok(forWaiting.every((r) => !r.read), "the untouched ticket keeps its alerts");
    });

    it("cannot mark another user's notification read", async () => {
      const id = randomUUID();
      await client.query(
        `INSERT INTO notifications (id,organization_id,user_id,title,body,href) VALUES ($1,$2,$3,'t','b','/x')`,
        [id, orgA, customerA],
      );

      // The exact predicate markNotificationRead applies for the *wrong* actor.
      const stolen = await client.query(
        "update notifications set read=true where id=$1 and user_id=$2",
        [id, adminA],
      );
      assert.equal(stolen.rowCount, 0, "an admin must not mark a customer's row");
    });
  });

  describe("contact messages", () => {
    it("starts unhandled and can be marked handled", async () => {
      const id = randomUUID();
      await client.query(
        `INSERT INTO contact_messages (id,name,email,topic,message)
         VALUES ($1,'Test Sender','sender@example.com','sales','Hello there, a test message.')`,
        [id],
      );
      const before = await client.query("select handled_at from contact_messages where id=$1", [id]);
      assert.equal(before.rows[0].handled_at, null);

      await client.query("UPDATE contact_messages SET handled_at=now() WHERE id=$1", [id]);
      const afterRow = await client.query("select handled_at from contact_messages where id=$1", [id]);
      assert.ok(afterRow.rows[0].handled_at instanceof Date);
    });
  });
}
