import { expect, test } from "@playwright/test";
import { gotoReady, ROOT_URL, signIn, TENANT_URL } from "./helpers";

/**
 * Host routing for workspaces (step 1 of docs/multi-tenancy.md).
 *
 * Seeded organisations: "acme" (active) and "initech" (suspended).
 */

const SUSPENDED_URL = "http://initech.localhost:3300";

test.describe("workspaces on subdomains", () => {
  test("the root sign-in finds a workspace and sends you to its subdomain", async ({ page }) => {
    await gotoReady(page, `${ROOT_URL}/sign-in`);
    await page.getByLabel("Workspace").fill("acme");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page).toHaveURL(`${TENANT_URL}/sign-in`, { timeout: 20_000 });
    await expect(page.getByText("Sign in to Acme on Handly.")).toBeVisible();
  });

  test("the root sign-in says when a workspace does not exist", async ({ page }) => {
    await gotoReady(page, `${ROOT_URL}/sign-in`);
    await page.getByLabel("Workspace").fill("no-such-workspace");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByText(/There is no workspace at no-such-workspace\./)).toBeVisible();
    await expect(page).toHaveURL(`${ROOT_URL}/sign-in`);
  });

  test("unknown, reserved and nested subdomains are not served", async ({ page }) => {
    for (const url of [
      "http://no-such-workspace.localhost:3300/sign-in",
      "http://api.localhost:3300/",
      "http://a.acme.localhost:3300/",
    ]) {
      const response = await page.goto(url);
      expect(response?.status(), url).toBe(404);
    }
  });

  test("tenant routes cannot be reached by path", async ({ page }) => {
    // From the root domain…
    expect((await page.goto(`${ROOT_URL}/t/acme/sign-in`))?.status()).toBe(404);
    // …or by naming another workspace from inside one.
    expect((await page.goto(`${TENANT_URL}/t/initech/sign-in`))?.status()).toBe(404);
  });

  test("workspace pages are not on the root domain, and marketing is not on workspaces", async ({
    page,
  }) => {
    expect((await page.goto(`${ROOT_URL}/dashboard`))?.status()).toBe(404);
    expect((await page.goto(`${TENANT_URL}/pricing`))?.status()).toBe(404);
  });

  test("a suspended workspace shows the suspended page and refuses sign-in", async ({ page }) => {
    await page.goto(`${SUSPENDED_URL}/sign-in`);
    await expect(page.getByRole("heading", { name: "This workspace is suspended" })).toBeVisible();
    await expect(page.locator("#signin-email")).toHaveCount(0);
  });

  test("a session belongs to the workspace host only", async ({ page, context }) => {
    await signIn(page, "admin");
    await expect(page).toHaveURL(`${TENANT_URL}/admin`);

    const sessionCookie = (cookies: { name: string }[]) =>
      cookies.find((c) => c.name.includes("session_token"));

    // Host-only: set for acme.localhost, never sent to the root or another workspace.
    expect(sessionCookie(await context.cookies(TENANT_URL))).toBeTruthy();
    expect(sessionCookie(await context.cookies(ROOT_URL))).toBeUndefined();
    expect(sessionCookie(await context.cookies(SUSPENDED_URL))).toBeUndefined();
  });

  test("signing out lands on the workspace's own sign-in page", async ({ page }) => {
    // A server-action redirect here once rendered the root domain's
    // workspace finder under the workspace's address.
    await signIn(page, "alex");
    await page.getByRole("button", { name: /sign out/i }).click();
    await expect(page).toHaveURL(`${TENANT_URL}/sign-in`, { timeout: 30_000 });
    await expect(page.getByText("Sign in to Acme on Handly.")).toBeVisible();
    await expect(page.getByLabel("Workspace")).toHaveCount(0);
  });

  test("the workspace home sends people where they belong", async ({ page }) => {
    await page.goto(`${TENANT_URL}/`);
    await expect(page).toHaveURL(`${TENANT_URL}/sign-in`);

    await signIn(page, "alex");
    await page.goto(`${TENANT_URL}/`);
    await expect(page).toHaveURL(`${TENANT_URL}/dashboard`);

    // Signed-in visitors are sent away from the auth pages, by the server
    // checking the session (not the proxy checking for a cookie).
    for (const path of ["/sign-in", "/sign-up", "/forgot-password"]) {
      await page.goto(`${TENANT_URL}${path}`);
      await expect(page).toHaveURL(`${TENANT_URL}/dashboard`);
    }
  });
});
