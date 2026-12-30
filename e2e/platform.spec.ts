import { expect, test, type APIRequestContext } from "@playwright/test";
import { gotoReady, platformSignIn, registerOrganization, reloadReady, ROOT_URL, stamp, submitSignUpForm, TENANT_URL, USERS, workspaceUrl } from "./helpers";

/**
 * The platform console at /admin/platform (docs/multi-tenancy.md §10): root
 * domain, platform staff only. The seed creates an admin (platform@handly.app)
 * and a manager (manager@handly.app).
 */

const CONSOLE = `${ROOT_URL}/admin/platform`;

const INVALID = "That email and password combination is not valid.";

test.describe("platform access", () => {
  test("anonymous visitors are sent to the platform sign-in", async ({ page }) => {
    for (const path of ["/admin/platform", "/admin/platform/messages", "/admin/platform/staff", "/admin/platform/activity", "/admin/platform/my-activity", "/admin"]) {
      await page.goto(`${ROOT_URL}${path}`);
      await expect(page, path).toHaveURL(/\/admin\/platform\/sign-in\?next=/);
    }
  });

  test("the old /platform address redirects to /admin/platform", async ({ page }) => {
    await page.goto(`${ROOT_URL}/platform/audit`);
    await expect(page).toHaveURL(/\/admin\/platform\/sign-in\?next=%2Fadmin%2Fplatform%2Faudit/);
  });

  test("workspace accounts cannot sign in to the console", async ({ page }) => {
    await platformSignIn(page, USERS.admin.email, USERS.admin.password);
    await expect(page.getByText(INVALID)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/admin\/platform\/sign-in/);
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
    await page.waitForURL(CONSOLE, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
    await gotoReady(page, `${CONSOLE}/organizations`);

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
    await page.waitForURL(CONSOLE, { timeout: 30_000 });
    await gotoReady(page, `${CONSOLE}/organizations`);
    await page.getByRole("link", { name: `E2E Org ${slug}` }).first().click();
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
    await page.waitForURL(`${CONSOLE}/organizations`, { timeout: 30_000 });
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

    // …and every step is in platform activity.
    await gotoReady(page, `${CONSOLE}/activity`);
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
    await page.waitForURL(CONSOLE, { timeout: 30_000 });
    await gotoReady(page, `${CONSOLE}/messages`);
    const message = page.locator("li", { hasText: unique });
    await expect(message).toBeVisible();
    await message.getByRole("button", { name: "Mark handled" }).click();
    await expect(message.getByRole("button", { name: "Reopen" })).toBeVisible({ timeout: 20_000 });
  });
});

/** The newest email of `tag` sent to `to`, from the e2e server's local outbox. */
async function waitForEmail(request: APIRequestContext, to: string, tag: string): Promise<string> {
  let link = "";
  await expect
    .poll(
      async () => {
        const emails = (await (await request.get(`${ROOT_URL}/api/dev/emails?to=${encodeURIComponent(to)}`)).json()) as {
          tag: string;
          text: string;
        }[];
        const match = emails.find((e) => e.tag === tag)?.text.match(/: (https?:\/\/\S+)/);
        link = match?.[1] ?? "";
        return Boolean(link);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return link;
}

test.describe("platform staff", () => {
  test("managers run the console but can't see or open staff management", async ({ page }) => {
    await platformSignIn(page, "manager@handly.app");
    await page.waitForURL(CONSOLE, { timeout: 30_000 });
    const nav = page.getByRole("navigation", { name: "Platform" }).first();
    await expect(nav.getByRole("link", { name: "Organisations" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Staff" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Platform activity" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "My activity" })).toBeVisible();
    await expect(page.locator("aside").first()).toContainText("Manager");

    for (const path of ["/staff", "/activity", "/audit"]) {
      await page.goto(`${CONSOLE}${path}`);
      await expect(page, path).toHaveURL(CONSOLE);
    }
    await gotoReady(page, `${CONSOLE}/my-activity`);
    await expect(page.getByRole("heading", { name: "My activity", level: 1 })).toBeVisible();

    // Deleting an organisation is for admins; suspended Initech could be deleted.
    await gotoReady(page, `${CONSOLE}/organizations`);
    await page.getByRole("link", { name: "Initech", exact: true }).click();
    await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Delete permanently" })).toHaveCount(0);
  });

  test("an admin invites a manager, who chooses a password and signs in", async ({ page, browser, request }) => {
    test.setTimeout(180_000);
    const email = `staff-${stamp()}@example.com`;

    await platformSignIn(page);
    await page.waitForURL(CONSOLE, { timeout: 30_000 });
    await gotoReady(page, `${CONSOLE}/staff`);
    await page.getByLabel("Name", { exact: true }).fill("Sam Staff");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Role", { exact: true }).selectOption({ label: "Manager" });
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByText("Invitation sent")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("tr", { hasText: email })).toContainText("Invitation pending");

    // The invitee opens the emailed link in their own browser.
    const link = await waitForEmail(request, email, "platform-staff-invitation");
    const invitee = await (await browser.newContext()).newPage();
    await gotoReady(invitee, link);
    await expect(invitee.getByRole("heading", { name: "Welcome to the console" })).toBeVisible();
    await invitee.getByLabel("New password").fill("sam-staff-password-1");
    await invitee.getByLabel("Repeat the password").fill("sam-staff-password-1");
    await invitee.getByRole("button", { name: "Save password" }).click();
    await expect(invitee.getByText("Password saved")).toBeVisible({ timeout: 30_000 });

    await platformSignIn(invitee, email, "sam-staff-password-1");
    await invitee.waitForURL(CONSOLE, { timeout: 30_000 });
    await expect(invitee.locator("aside").first()).toContainText("Manager");

    // Suspending them signs them out of the console at once.
    await reloadReady(page);
    const row = page.locator("tr", { hasText: email });
    await expect(row).not.toContainText("Invitation pending");
    await row.getByRole("button", { name: "Suspend" }).click();
    await page.getByRole("button", { name: "Suspend account" }).click();
    await expect(page.locator("tr", { hasText: email })).toContainText("Suspended", { timeout: 30_000 });
    await invitee.goto(CONSOLE);
    await expect(invitee).toHaveURL(/\/admin\/platform\/sign-in/);

    await gotoReady(page, `${CONSOLE}/activity`);
    await expect(page.locator("li", { hasText: "Sam Staff" }).filter({ hasText: "invited" }).first()).toBeVisible();

    // The admin's own activity reads "You invited …".
    await gotoReady(page, `${CONSOLE}/my-activity`);
    await expect(page.locator("li", { hasText: "Sam Staff" }).filter({ hasText: "You invited" }).first()).toBeVisible();
  });
});
