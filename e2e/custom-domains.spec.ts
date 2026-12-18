import { expect, test } from "@playwright/test";
import { gotoReady, registerOrganization, ROOT_URL, signIn, stamp, TENANT_URL, workspaceUrl } from "./helpers";

/**
 * Custom domains (step 8 of docs/multi-tenancy.md).
 *
 * Browsers resolve *.localhost to this machine, and outside production a
 * *.localhost custom domain passes the DNS check, so the whole flow runs
 * without real DNS. The e2e server disables the routing cache.
 */

test.describe("custom domains", () => {
  test("a workspace adds a domain, is served there, and falls back when it is removed", async ({ page }) => {
    test.setTimeout(240_000);
    const slug = await registerOrganization(page, `Domain Owner ${stamp()}`);
    const subdomain = workspaceUrl(slug);
    const hostname = `desk.${slug}co.localhost`;
    const custom = `http://${hostname}:3300`;

    // Not served before it is added.
    expect((await page.goto(`${custom}/sign-in`))?.status()).toBe(404);

    // Add: pending, with the DNS record to create.
    await gotoReady(page, `${subdomain}/admin/domain`);
    await page.getByLabel("Custom domain").fill(hostname);
    await page.getByRole("button", { name: "Add domain" }).click();
    await expect(page.getByText("Waiting for DNS")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("table")).toContainText("CNAME");
    await expect(page.locator("table")).toContainText("custom.localhost");
    // Still pending: not served yet.
    expect((await page.request.get(`${custom}/sign-in`)).status()).toBe(404);

    // Check: active.
    await page.getByRole("button", { name: "Check now" }).click();
    await expect(page.getByText("Domain verified")).toBeVisible({ timeout: 30_000 });

    // The custom domain serves this workspace, with its own sign-in.
    await gotoReady(page, `${custom}/sign-in`);
    await expect(page.getByText(`Sign in to E2E Org ${slug} on Handly.`)).toBeVisible();
    await page.locator("#signin-email").fill(`owner-${slug}@example.com`);
    await page.locator("#signin-password").fill("owner-password-123");
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(`${custom}/admin`, { timeout: 60_000 });

    // The subdomain now redirects there, keeping the path.
    await page.goto(`${subdomain}/admin/tickets`);
    await expect(page).toHaveURL(`${custom}/admin/tickets`);

    // Certificates may be issued for it.
    expect((await page.request.get(`${ROOT_URL}/api/domains/tls-check?domain=${hostname}`)).status()).toBe(200);

    // Remove it from the custom domain itself: the page moves to the subdomain.
    await gotoReady(page, `${custom}/admin/domain`);
    await page.getByRole("button", { name: "Remove" }).click();
    await page.waitForURL(`${subdomain}/admin/domain`, { timeout: 60_000 });

    // The subdomain serves the workspace again; the hostname is free and unserved.
    await expect(page.getByLabel("Custom domain")).toBeVisible({ timeout: 30_000 });
    expect((await page.request.get(`${custom}/sign-in`)).status()).toBe(404);
    expect((await page.request.get(`${ROOT_URL}/api/domains/tls-check?domain=${hostname}`)).status()).toBe(404);
  });

  test("a hostname another workspace uses is refused", async ({ page, browser }) => {
    test.setTimeout(180_000);
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    const slug = await registerOrganization(ownerPage, `Claimer ${stamp()}`);
    const hostname = `help.${slug}co.localhost`;

    await gotoReady(ownerPage, `${workspaceUrl(slug)}/admin/domain`);
    await ownerPage.getByLabel("Custom domain").fill(hostname);
    await ownerPage.getByRole("button", { name: "Add domain" }).click();
    await expect(ownerPage.getByText("Waiting for DNS")).toBeVisible({ timeout: 30_000 });
    await ownerContext.close();

    // Acme's owner tries to take the same hostname.
    await signIn(page, "admin");
    await gotoReady(page, `${TENANT_URL}/admin/domain`);
    await page.getByLabel("Custom domain").fill(hostname);
    await page.getByRole("button", { name: "Add domain" }).click();
    await expect(page.getByText("That hostname is already in use by another workspace.")).toBeVisible({
      timeout: 30_000,
    });
  });

  test("agents cannot manage the domain", async ({ page }) => {
    await signIn(page, "agent");
    await page.goto(`${TENANT_URL}/admin/domain`);
    await expect(page).toHaveURL(`${TENANT_URL}/admin`);
    await expect(page.getByRole("navigation").first().getByRole("link", { name: "Custom domain" })).toHaveCount(0);
  });
});
