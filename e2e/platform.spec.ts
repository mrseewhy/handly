import { expect, test } from "@playwright/test";
import { gotoReady, platformSignIn, registerOrganization, reloadReady, ROOT_URL, stamp, submitSignUpForm, TENANT_URL, USERS, workspaceUrl } from "./helpers";

/**
 * The super-admin console (step 7 of docs/multi-tenancy.md): root domain,
 * platform staff only. The seed creates platform@handly.app.
 */

const INVALID = "That email and password combination is not valid.";

test.describe("platform access", () => {
  test("anonymous visitors are sent to the platform sign-in", async ({ page }) => {
    for (const path of ["/platform", "/platform/messages", "/platform/audit"]) {
      await page.goto(`${ROOT_URL}${path}`);
      await expect(page, path).toHaveURL(/\/platform\/sign-in\?next=/);
    }
  });

  test("workspace accounts cannot sign in to the console", async ({ page }) => {
    await platformSignIn(page, USERS.admin.email, USERS.admin.password);
    await expect(page.getByText(INVALID)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/platform\/sign-in/);
  });

  test("platform staff cannot sign in to a workspace", async ({ page }) => {
    await gotoReady(page, `${TENANT_URL}/sign-in`);
    await page.locator("#signin-email").fill("platform@handly.app");
    await page.locator("#signin-password").fill("handly-demo-2026");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page.getByText(INVALID)).toBeVisible({ timeout: 30_000 });
  });

  test("platform staff see every organisation, with counts but no tickets", async ({ page }) => {
    await platformSignIn(page);
    await page.waitForURL(`${ROOT_URL}/platform`, { timeout: 30_000 });

    for (const name of ["Acme", "Globex", "Initech"]) {
      await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(page.locator("tr", { hasText: "Initech" })).toContainText("Suspended");

    await page.getByRole("link", { name: "Acme", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();
    await expect(page.locator("main")).toContainText("admin@handly.app");
    // Counts only: no ticket subjects or threads.
    await expect(page.locator("main")).not.toContainText("Double charge on September invoice");
  });
});

test.describe("organisation lifecycle", () => {
  test("suspend, restore, then delete an organisation", async ({ page, browser }) => {
    test.setTimeout(240_000);

    // A fresh organisation, with its owner signed in in their own browser.
    const owner = await browser.newContext();
    const ownerPage = await owner.newPage();
    const slug = await registerOrganization(ownerPage, `Owner ${stamp()}`);
    const origin = workspaceUrl(slug);

    await platformSignIn(page);
    await page.waitForURL(`${ROOT_URL}/platform`, { timeout: 30_000 });
    await page.getByRole("link", { name: `E2E Org ${slug}` }).click();
    await expect(page.getByRole("heading", { name: `E2E Org ${slug}` })).toBeVisible();

    // Suspend: the workspace shows the suspended page, sessions end.
    await page.getByLabel("Reason").fill("E2E suspension check");
    await page.getByRole("button", { name: "Suspend" }).click();
    await expect(page.getByText("Organisation suspended")).toBeVisible({ timeout: 30_000 });
    await ownerPage.goto(`${origin}/admin`);
    await expect(ownerPage.getByRole("heading", { name: "This workspace is suspended" })).toBeVisible();

    // Restore: the workspace works again, and the owner signs in afresh.
    await reloadReady(page);
    await page.getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("Organisation restored")).toBeVisible({ timeout: 30_000 });
    await ownerPage.goto(`${origin}/admin`);
    await expect(ownerPage).toHaveURL(/\/sign-in/);

    // Delete: only once suspended, and only with the subdomain typed.
    await reloadReady(page);
    await page.getByLabel("Reason").fill("E2E deletion check");
    await page.getByRole("button", { name: "Suspend" }).click();
    await expect(page.getByText("Organisation suspended")).toBeVisible({ timeout: 30_000 });
    await reloadReady(page);
    const remove = page.getByRole("button", { name: "Delete permanently" });
    await expect(remove).toBeDisabled();
    await page.getByLabel(/to confirm/).fill(slug);
    await remove.click();
    await page.waitForURL(`${ROOT_URL}/platform`, { timeout: 30_000 });
    await expect(page.getByRole("link", { name: `E2E Org ${slug}` })).toHaveCount(0);

    // Gone from its subdomain…
    expect((await ownerPage.goto(`${origin}/sign-in`))?.status()).toBe(404);
    await owner.close();

    // …held for 30 days against new sign-ups…
    await gotoReady(page, `${ROOT_URL}/register`);
    await page.getByLabel("Organisation name").fill("Squatter Inc");
    await page.getByLabel("Your Handly address").fill(slug);
    await page.getByLabel("Your name").fill("Squatter");
    await page.getByLabel("Work email").fill(`squatter-${slug}@example.com`);
    await page.getByLabel("Password").fill("squatter-password-1");
    await submitSignUpForm(page.getByRole("button", { name: "Create workspace" }));
    await expect(page.getByText("That subdomain is taken.").first()).toBeVisible({ timeout: 30_000 });

    // …and every step is in the audit log.
    await gotoReady(page, `${ROOT_URL}/platform/audit`);
    for (const verb of ["created", "suspended", "restored", "deleted"]) {
      await expect(page.locator("li", { hasText: slug }).filter({ hasText: verb }).first()).toBeVisible();
    }
  });
});

test.describe("contact messages", () => {
  test("a marketing contact message reaches the console and can be handled", async ({ page }) => {
    const unique = `Platform message ${stamp()}`;
    await gotoReady(page, `${ROOT_URL}/contact`);
    await page.getByLabel(/name/i).fill("Curious Prospect");
    await page.getByLabel(/email/i).fill("prospect@example.com");
    await page.getByLabel(/topic/i).selectOption({ index: 1 }).catch(() => {});
    await page.getByLabel(/message/i).fill(`${unique}: do you offer annual billing?`);
    await page.getByRole("button", { name: /send|submit/i }).click();
    await expect(page.getByText(/thank|received|sent/i).first()).toBeVisible({ timeout: 20_000 });

    await platformSignIn(page);
    await page.waitForURL(`${ROOT_URL}/platform`, { timeout: 30_000 });
    await gotoReady(page, `${ROOT_URL}/platform/messages`);
    const message = page.locator("li", { hasText: unique });
    await expect(message).toBeVisible();
    await message.getByRole("button", { name: "Mark handled" }).click();
    await expect(message.getByRole("button", { name: "Reopen" })).toBeVisible({ timeout: 20_000 });
  });
});
