import { expect, test, type Browser, type Page } from "@playwright/test";
import { GLOBEX_URL, gotoReady, ROOT_URL, signIn, stamp, TENANT_URL } from "./helpers";

/**
 * Organisation sign-up, staff invitations and ownership transfer
 * (step 5 of docs/multi-tenancy.md).
 */

const workspaceUrl = (slug: string) => `http://${slug}.localhost:3300`;

/** Registers a new organisation on the root domain; returns its subdomain. */
async function registerOrganization(page: Page, ownerName = "Olu Owner"): Promise<string> {
  const slug = `e2e-${stamp()}`;
  await gotoReady(page, `${ROOT_URL}/register`);
  await page.getByLabel("Organisation name").fill(`E2E Org ${slug}`);
  await page.getByLabel("Your Handly address").fill(slug);
  await page.getByLabel("Your name").fill(ownerName);
  await page.getByLabel("Work email").fill(`owner-${slug}@example.com`);
  await page.getByLabel("Password").fill("owner-password-123");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(`${workspaceUrl(slug)}/admin`, { timeout: 60_000 });
  return slug;
}

/** Creates an invitation from the Team page and returns its one-time link. */
async function invite(page: Page, origin: string, email: string, role: "agent" | "admin") {
  await gotoReady(page, `${origin}/admin/admins`);
  await page.locator("#invite-email").fill(email);
  await page.locator("#invite-role").selectOption(role);
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = page.getByLabel("Invitation link");
  await expect(link).toBeVisible({ timeout: 30_000 });
  return link.inputValue();
}

/** Accepts an invitation in a fresh browser, as a new account. */
async function acceptAsNewAccount(browser: Browser, link: string, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await gotoReady(page, link);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Choose a password").fill("invited-password-123");
  await page.getByRole("button", { name: "Join the team" }).click();
  return { context, page };
}

test.describe("organisation sign-up", () => {
  test("creates the workspace and lands the owner in it, signed in", async ({ page }) => {
    const slug = await registerOrganization(page, "Olu Owner");

    await expect(page.getByText("Olu Owner").first()).toBeVisible();
    await expect(page.getByRole("navigation").first().getByRole("link", { name: "Team" })).toBeVisible();
    await expect(page.locator("aside").first()).toContainText("Owner");

    // The new workspace is empty: nothing from Acme or Globex.
    await page.goto(`${workspaceUrl(slug)}/admin/tickets`);
    await expect(page.locator("body")).not.toContainText("HND-1042");
  });

  test("refuses a taken or reserved subdomain", async ({ page }) => {
    for (const [subdomain, message] of [
      ["acme", "That subdomain is taken."],
      ["api", "That subdomain is reserved."],
    ]) {
      await gotoReady(page, `${ROOT_URL}/register`);
      await page.getByLabel("Organisation name").fill("Taken Inc");
      await page.getByLabel("Your Handly address").fill(subdomain);
      await page.getByLabel("Your name").fill("Someone");
      await page.getByLabel("Work email").fill("someone@example.com");
      await page.getByLabel("Password").fill("someone-password-1");
      await page.getByRole("button", { name: "Create workspace" }).click();
      await expect(page.getByText(message).first()).toBeVisible({ timeout: 30_000 });
      await expect(page).toHaveURL(`${ROOT_URL}/register`);
    }
  });

  test("a sign-in link works once", async ({ page }) => {
    // Reaching the handoff endpoint with a made-up token lands on sign-in.
    await page.goto(`${TENANT_URL}/api/auth/handoff?token=not-a-real-token`);
    await expect(page).toHaveURL(/\/sign-in\?handoff=expired/);
    await expect(page.getByText(/link has expired or was already used/i)).toBeVisible();
  });
});

test.describe("staff invitations", () => {
  test("an invited person creates an account and joins as an agent", async ({ page, browser }) => {
    test.setTimeout(150_000);
    await signIn(page, "admin");
    const email = `invitee-${stamp()}@example.com`;
    const link = await invite(page, TENANT_URL, email, "agent");
    expect(link).toMatch(/^http:\/\/acme\.localhost:3300\/invite\/[A-Za-z0-9_-]+$/);

    // The open invitation is listed and can be seen by the inviter.
    await page.reload();
    await expect(page.getByText(email)).toBeVisible();

    const { context, page: invitee } = await acceptAsNewAccount(browser, link, "Ivy Invitee");
    await invitee.waitForURL(`${TENANT_URL}/admin`, { timeout: 60_000 });
    await expect(invitee.locator("aside").first()).toContainText("Agent");

    // The link is spent.
    await gotoReady(invitee, link);
    await expect(invitee.getByText("This invitation has already been used.")).toBeVisible();
    await context.close();

    // The new agent is on the team.
    await gotoReady(page, "/admin/admins");
    await expect(page.locator("tr", { hasText: "Ivy Invitee" })).toContainText("Agent");
  });

  test("an invitation link does nothing in another workspace", async ({ page }) => {
    await signIn(page, "admin");
    const link = await invite(page, TENANT_URL, `elsewhere-${stamp()}@example.com`, "admin");
    const token = link.split("/invite/")[1];

    await gotoReady(page, `${GLOBEX_URL}/invite/${token}`);
    await expect(page.getByText("This invitation link is not valid.")).toBeVisible();
  });

  test("an existing customer signs in to accept, and becomes staff", async ({ page, browser }) => {
    test.setTimeout(150_000);
    // A throwaway customer, so the seeded ones keep their roles.
    const email = `upgrade-${stamp()}@example.com`;
    const customer = await browser.newContext();
    const customerPage = await customer.newPage();
    await gotoReady(customerPage, `${TENANT_URL}/sign-up`);
    await customerPage.locator("#signup-name").fill("Una Upgrade");
    await customerPage.locator("#signup-email").fill(email);
    await customerPage.locator("#signup-password").fill("upgrade-password-1");
    await customerPage.getByRole("button", { name: /create account/i }).click();
    await customerPage.waitForURL(/\/dashboard/, { timeout: 30_000 });

    await signIn(page, "admin");
    const link = await invite(page, TENANT_URL, email, "agent");

    await gotoReady(customerPage, link);
    await customerPage.getByRole("button", { name: "Accept invitation" }).click();
    await customerPage.waitForURL(`${TENANT_URL}/admin`, { timeout: 30_000 });
    await expect(customerPage.locator("aside").first()).toContainText("Agent");
    await customer.close();
  });
});

test.describe("ownership", () => {
  test("the owner hands the workspace to an admin and becomes an admin", async ({ page, browser }) => {
    test.setTimeout(180_000);
    const slug = await registerOrganization(page, "First Owner");
    const origin = workspaceUrl(slug);

    const link = await invite(page, origin, `second-${slug}@example.com`, "admin");
    const { context, page: second } = await acceptAsNewAccount(browser, link, "Second Owner");
    await second.waitForURL(`${origin}/admin`, { timeout: 60_000 });
    await context.close();

    await gotoReady(page, `${origin}/admin/admins`);
    await page.getByRole("button", { name: "Make Second Owner the owner" }).click();
    await page.getByRole("button", { name: "Transfer ownership" }).click();

    await expect(page.getByText("Ownership transferred")).toBeVisible({ timeout: 30_000 });

    // The Role column (second cell), not the whole row: both names contain "Owner".
    const roleOf = (name: string) => page.locator("tr", { hasText: name }).locator("td").nth(1);
    await page.reload();
    await expect(roleOf("Second Owner")).toHaveText("Owner");
    await expect(roleOf("First Owner")).toHaveText("Admin");
    await expect(page.locator("aside").first()).toContainText("Admin");
  });
});
