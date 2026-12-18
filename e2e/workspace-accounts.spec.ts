import { expect, test, type Page } from "@playwright/test";
import { gotoReady, signIn, signOut, stamp, submitSignUpForm, TENANT_URL, USERS } from "./helpers";

/**
 * Accounts belong to one workspace (step 3 of docs/multi-tenancy.md).
 *
 * "umbrella" is an empty second workspace created by global-setup.ts.
 */

const OTHER_URL = "http://umbrella.localhost:3300";

/** The sign-in form's deliberately vague error (lib/data/actions/auth.ts). */
const INVALID_CREDENTIALS = "That email and password combination is not valid.";

async function signUpAt(page: Page, origin: string, name: string, email: string, password: string) {
  await gotoReady(page, `${origin}/sign-up`);
  await page.locator("#signup-name").fill(name);
  await page.locator("#signup-email").fill(email);
  await page.locator("#signup-password").fill(password);
  await submitSignUpForm(page.getByRole("button", { name: /create account/i }));
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-up"), { timeout: 30_000 });
}

async function trySignIn(page: Page, origin: string, email: string, password: string) {
  await gotoReady(page, `${origin}/sign-in`);
  await page.locator("#signin-email").fill(email);
  await page.locator("#signin-password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
}

test.describe("accounts per workspace", () => {
  test("one email can hold separate accounts in two workspaces", async ({ page }) => {
    const email = `shared-${stamp()}@example.com`;

    await signUpAt(page, TENANT_URL, "Shared In Acme", email, "acme-password-123");
    await expect(page).toHaveURL(`${TENANT_URL}/dashboard`);

    // The same address is free in another workspace, with a different password.
    await signUpAt(page, OTHER_URL, "Shared In Umbrella", email, "umbrella-password-123");
    await expect(page).toHaveURL(`${OTHER_URL}/dashboard`);
    await expect(page.getByText("Shared In Umbrella").first()).toBeVisible();
  });

  test("an account from one workspace cannot sign in to another", async ({ page }) => {
    await trySignIn(page, OTHER_URL, USERS.alex.email, USERS.alex.password);

    await expect(page.getByText(INVALID_CREDENTIALS)).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(`${OTHER_URL}/sign-in`);
  });

  test("signing in works while the browser holds a stale session cookie", async ({ page, context }) => {
    // A cookie for a session that no longer exists (expired, deleted, or
    // ended by a suspension) used to make sign-in clear the fresh cookie in
    // the same response, so the user bounced straight back to /sign-in.
    await signIn(page, "alex");
    const stale = (await context.cookies(TENANT_URL)).find((c) => c.name.includes("session_token"));
    expect(stale, "sign-in should set a session cookie").toBeTruthy();

    await signOut(page); // deletes the session (and the cookie)
    await context.addCookies([stale!]); // …but the browser holds the old cookie again

    await signIn(page, "alex");
    await expect(page).toHaveURL(`${TENANT_URL}/dashboard`);
    await page.goto(`${TENANT_URL}/dashboard/tickets`);
    await expect(page).toHaveURL(`${TENANT_URL}/dashboard/tickets`);
  });

  test("suspending a user ends their session and blocks sign-in", async ({ page, browser }) => {
    const name = `Suspend Me ${stamp()}`;
    const email = `suspend-${stamp()}@example.com`;
    const password = "suspend-me-password-1";

    // The customer signs up and stays signed in, in their own browser.
    const customerContext = await browser.newContext({ baseURL: TENANT_URL });
    const customer = await customerContext.newPage();
    await signUpAt(customer, TENANT_URL, name, email, password);
    await expect(customer).toHaveURL(`${TENANT_URL}/dashboard`);

    // An admin suspends them.
    await signIn(page, "admin");
    await page.goto("/admin/users");
    await page.getByRole("button", { name: `Suspend ${name}` }).click();
    await page.getByRole("button", { name: "Suspend user" }).click();
    await expect(page.getByRole("button", { name: `Restore ${name}` })).toBeVisible({
      timeout: 20_000,
    });
    await signOut(page);

    // Their live session is gone…
    await customer.goto(`${TENANT_URL}/dashboard`);
    await expect(customer).toHaveURL(/\/sign-in/, { timeout: 20_000 });

    // …and they cannot start a new one.
    await trySignIn(customer, TENANT_URL, email, password);
    await expect(customer.getByText(INVALID_CREDENTIALS)).toBeVisible({ timeout: 20_000 });
    await expect(customer).toHaveURL(/\/sign-in/);

    await customerContext.close();
  });
});
