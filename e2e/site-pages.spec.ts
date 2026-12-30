import { expect, test } from "@playwright/test";
import { gotoReady, ROOT_URL, signIn, TENANT_URL } from "./helpers";

/** Legal pages, not-found pages, search engine files and the AI setting's access. */

test("privacy and terms are linked from the footer and both sign-up forms", async ({ page }) => {
  await gotoReady(page, ROOT_URL);
  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  await expect(footer.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");

  for (const [path, heading] of [["/privacy", "Privacy"], ["/terms", "Terms"]]) {
    expect((await page.goto(`${ROOT_URL}${path}`))?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  }

  await gotoReady(page, `${ROOT_URL}/register`);
  await expect(page.locator("main").getByRole("link", { name: "terms" })).toHaveAttribute("href", "/terms");
  // On a workspace the links lead to the main site: /privacy doesn't exist there.
  await gotoReady(page, `${TENANT_URL}/sign-up`);
  await expect(page.getByRole("link", { name: "privacy policy" })).toHaveAttribute("href", `${ROOT_URL}/privacy`);
});

test("unknown addresses and tickets get a helpful 404", async ({ page }) => {
  for (const url of [`${ROOT_URL}/nothing-here`, `${TENANT_URL}/nothing-here`]) {
    expect((await page.goto(url))?.status(), url).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
  await signIn(page, "alex");
  expect((await page.goto(`${TENANT_URL}/dashboard/tickets/HND-999999`))?.status()).toBe(404);
  await expect(page.locator("main").getByRole("link", { name: "My tickets" })).toBeVisible();
});

test("search engines may index the main site but no workspace", async ({ request }) => {
  const main = await (await request.get(`${ROOT_URL}/robots.txt`)).text();
  expect(main).toContain("Allow: /");
  expect(main).toContain(`Sitemap: ${ROOT_URL}/sitemap.xml`);
  expect(await (await request.get(`${ROOT_URL}/sitemap.xml`)).text()).toContain(`${ROOT_URL}/privacy`);

  const workspace = await (await request.get(`${TENANT_URL}/robots.txt`)).text();
  expect(workspace).toMatch(/Disallow: \/\s*$/m);
  expect(workspace).not.toContain("Allow: /\n");
});

test("only owners and admins reach the AI setting", async ({ page }) => {
  await signIn(page, "agent");
  await page.goto("/admin/ai");
  await expect(page).toHaveURL(/\/admin$/);
});
