import { expect, test } from "@playwright/test";
import pg from "pg";
import { sslFor } from "../lib/db/ssl.ts";
import { createTicket, emailsTo, gotoReady, signIn, signOut, stamp, TENANT_URL, USERS, waitForEmail } from "./helpers";

/** Emails about tickets, and changes made to one ticket at the same moment. */

test.describe("ticket emails", () => {
  test("the customer hears about their ticket, and staff about the customer", async ({ page, request }) => {
    test.setTimeout(240_000);
    const subject = `Emailed ${stamp()}`;
    await signIn(page, "alex");
    const id = await createTicket(page, { subject, description: "Please tell me by email when this moves." });

    const received = await waitForEmail(request, USERS.alex.email, "ticket-received", id);
    expect(received.text).toContain(`${TENANT_URL}/dashboard/tickets/${id}`);
    const opened = await waitForEmail(request, USERS.admin.email, "ticket-new", id);
    expect(opened.text).toContain("Please tell me by email when this moves.");
    expect(opened.text).toContain(`${TENANT_URL}/admin/tickets/${id}`);
    await signOut(page);

    // An internal note first, then a public reply: only the reply is emailed.
    await signIn(page, "admin");
    await gotoReady(page, `/admin/tickets/${id}`);
    const secret = `staff only ${stamp()}`;
    await page.locator("#reply").fill(secret);
    await page.getByLabel(/Internal note/).check();
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText(secret)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#reply")).toHaveValue("", { timeout: 30_000 });

    await page.getByRole("checkbox").uncheck();
    const answer = `Here is the fix ${stamp()}`;
    await page.locator("#reply").fill(answer);
    await page.getByRole("button", { name: "Send reply" }).click();
    await waitForEmail(request, USERS.alex.email, "ticket-agent-reply", answer);

    await expect(page.locator("#status")).toBeEnabled({ timeout: 30_000 });
    await page.locator("#status").selectOption("resolved");
    await waitForEmail(request, USERS.alex.email, "ticket-resolved", id);

    const toCustomer = await emailsTo(request, USERS.alex.email);
    expect(toCustomer.some((e) => e.text.includes(secret))).toBe(false);
    // The person who made a change isn't emailed about it.
    const toAdmin = await emailsTo(request, USERS.admin.email);
    expect(toAdmin.some((e) => e.text.includes(answer))).toBe(false);
  });
});

test("a reply sent during a status change does not undo it", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "alex");
  const id = await createTicket(page, {
    subject: `Same moment ${stamp()}`,
    description: "Two people act on this ticket at the same time.",
  });
  await signOut(page);
  await signIn(page, "admin");
  await gotoReady(page, `/admin/tickets/${id}`);

  // global-setup.ts points DATABASE_URL at the test database.
  const url = process.env.DATABASE_URL!;
  const db = new pg.Client({ connectionString: url, ssl: sslFor(url) });
  await db.connect();
  try {
    // Another person's status change, not yet committed.
    await db.query("BEGIN");
    await db.query("UPDATE tickets SET status = 'on_hold' WHERE organization_id = 'org_acme' AND id = $1", [id]);

    const body = `Sent at the same moment ${stamp()}`;
    await page.locator("#reply").fill(body);
    await page.getByRole("button", { name: "Send reply" }).click();
    // The reply waits for that change instead of using the old status.
    await expect
      .poll(async () => {
        const { rows } = await db.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        return rows[0].n;
      }, { timeout: 30_000 })
      .toBeGreaterThan(0);
    await db.query("COMMIT");

    // Cleared once the reply is saved; until then the text is still in the box.
    await expect(page.locator("#reply")).toHaveValue("", { timeout: 30_000 });
    const { rows } = await db.query("SELECT status FROM tickets WHERE organization_id = 'org_acme' AND id = $1", [id]);
    expect(rows[0].status).toBe("on_hold");
  } finally {
    await db.end();
  }
});
