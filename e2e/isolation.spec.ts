import { expect, test, type Page } from "@playwright/test";
import { GLOBEX_URL, gotoReady, signIn, signOut, stamp, TENANT_URL } from "./helpers";

/**
 * Workspace isolation sweep (step 4 of docs/multi-tenancy.md).
 *
 * Acme and Globex are both seeded with their own people and tickets. Some
 * ticket ids exist in both (HND-1042), some only in Globex (HND-1, HND-2), and
 * alex@brightpath.io has a separate account in each. Every check below tries
 * to reach Globex's data from inside Acme and expects nothing.
 */

const GLOBEX_ONLY_TICKETS = ["HND-1", "HND-2"];
const GLOBEX_MARKERS = ["Globex:", "Grace Obi", "Leo Park", "Priya Nair", "GLOBEX-INTERNAL"];

async function expectNoGlobexText(page: Page, where: string) {
  const body = page.locator("body");
  for (const marker of GLOBEX_MARKERS) {
    await expect(body, `${where} must not show "${marker}"`).not.toContainText(marker);
  }
}

test.describe("workspace isolation", () => {
  test("Acme staff see none of Globex's tickets, people or activity", async ({ page }) => {
    test.setTimeout(150_000);
    await signIn(page, "admin");

    for (const path of [
      "/admin",
      "/admin/tickets",
      "/admin/tickets/unanswered",
      "/admin/tickets/answered",
      "/admin/users",
      "/admin/admins",
      "/admin/activity",
      "/admin/my-activity",
      "/admin/notifications",
    ]) {
      await page.goto(path);
      await expectNoGlobexText(page, path);
    }

    // Searching the queue for Globex's subject finds nothing.
    await page.goto(`/admin/tickets?q=${encodeURIComponent("warehouse")}`);
    await expectNoGlobexText(page, "ticket search");
  });

  test("a ticket id that exists in both workspaces shows each workspace its own ticket", async ({
    page,
  }) => {
    await signIn(page, "admin");
    await page.goto("/admin/tickets/HND-1042");
    await expect(page.getByRole("heading", { name: "Double charge on September invoice" })).toBeVisible();
    await expectNoGlobexText(page, "Acme's HND-1042");

    await signIn(page, "grace", GLOBEX_URL);
    await page.goto(`${GLOBEX_URL}/admin/tickets/HND-1042`);
    await expect(
      page.getByRole("heading", { name: "Globex: shipment tracking page shows the wrong warehouse" }),
    ).toBeVisible();
  });

  test("Globex-only ticket ids are not found in Acme, for staff or customers", async ({ page }) => {
    await signIn(page, "admin");
    for (const id of GLOBEX_ONLY_TICKETS) {
      const response = await page.goto(`/admin/tickets/${id}`);
      expect(response?.status(), `staff: /admin/tickets/${id}`).toBe(404);
    }

    // Alex has an account in both workspaces; Acme's Alex must not see
    // Globex-Alex's ticket (HND-2).
    await signOut(page);
    await signIn(page, "alex");
    await page.goto("/dashboard/tickets");
    await expectNoGlobexText(page, "Acme Alex's tickets");
    for (const id of GLOBEX_ONLY_TICKETS) {
      const response = await page.goto(`/dashboard/tickets/${id}`);
      expect(response?.status(), `customer: /dashboard/tickets/${id}`).toBe(404);
    }
  });

  test("an attachment from one workspace cannot be downloaded from another", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);

    // A Globex customer attaches a file to a new ticket.
    const globex = await browser.newContext({ baseURL: GLOBEX_URL });
    const priya = await globex.newPage();
    await signIn(priya, "priya", GLOBEX_URL);
    await gotoReady(priya, `${GLOBEX_URL}/dashboard/tickets/new`);
    await priya.getByLabel("Subject").fill(`Globex: private file ${stamp()}`);
    await priya.getByLabel("Description").fill("Attaching our private shipping manifest for review.");
    await priya.getByLabel("Category").selectOption("other");
    await priya.locator('input[type="file"]').setInputFiles({
      name: "manifest.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("globex-private-manifest"),
    });
    await expect(priya.getByText(/manifest\.txt/).first()).toBeVisible();
    await priya.getByRole("button", { name: /submit ticket/i }).click();
    await expect(priya.getByText("Ticket created")).toBeVisible({ timeout: 30_000 });
    const ticketHref = await priya.getByRole("link", { name: /open ticket/i }).getAttribute("href");
    await priya.goto(`${GLOBEX_URL}${ticketHref}`);
    const href = await priya.getByRole("link", { name: /manifest\.txt/i }).getAttribute("href");
    expect(href).toMatch(/^\/api\/attachments\//);

    // Globex can download it…
    expect((await priya.request.get(`${GLOBEX_URL}${href}`)).status()).toBe(200);
    await globex.close();

    // …Acme's owner, signed in to Acme, gets "not found" for the same id.
    await signIn(page, "admin");
    const fromAcme = await page.request.get(`${TENANT_URL}${href}`);
    expect(fromAcme.status()).toBe(404);
  });

  test("Globex staff see none of Acme's tickets or people", async ({ page }) => {
    await signIn(page, "grace", GLOBEX_URL);
    for (const path of ["/admin/tickets", "/admin/users", "/admin/admins"]) {
      await page.goto(`${GLOBEX_URL}${path}`);
      const body = page.locator("body");
      for (const marker of ["Maya Lindqvist", "Sam Okafor", "Dana Whitfield", "Double charge on September invoice"]) {
        await expect(body, `${path} must not show "${marker}"`).not.toContainText(marker);
      }
    }
    // HND-1044 exists only in Acme.
    expect((await page.goto(`${GLOBEX_URL}/admin/tickets/HND-1044`))?.status()).toBe(404);
  });
});
