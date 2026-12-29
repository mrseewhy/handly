import { expect, test } from "@playwright/test";
import { createTicket, gotoReady, signIn, signOut, stamp, submitSignUpForm } from "./helpers";

/**
 * Roles inside a workspace (lib/roles.ts, docs/multi-tenancy.md §6).
 *
 * Acme: Maya is the owner ("admin" in USERS), Sam is an agent.
 */

test.describe("roles", () => {
  test("an agent works the queue but cannot manage people", async ({ page }) => {
    await signIn(page, "agent");

    await page.goto("/admin/tickets");
    await expect(page).toHaveURL(/\/admin\/tickets$/);

    const nav = page.getByRole("navigation").first();
    await expect(nav.getByRole("link", { name: "All tickets" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Team" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Users" })).toHaveCount(0);
    // Agents see their own activity, never the whole workspace's.
    await expect(nav.getByRole("link", { name: "Workspace activity" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "My activity" })).toBeVisible();

    // Typing the URLs sends them back to the staff dashboard.
    for (const path of ["/admin/users", "/admin/admins", "/admin/activity"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/admin$/);
    }
  });

  test("the owner sees the team with roles, and cannot change their own row", async ({ page }) => {
    await signIn(page, "admin");
    await page.goto("/admin/admins");

    const ownerRow = page.locator("tr", { hasText: "Maya Lindqvist" });
    await expect(ownerRow).toContainText("Owner");
    await expect(ownerRow.getByRole("button")).toHaveCount(0);

    const agentRow = page.locator("tr", { hasText: "Sam Okafor" });
    await expect(agentRow).toContainText("Agent");
    await expect(agentRow.getByRole("button", { name: "Make Sam Okafor an admin" })).toBeVisible();
  });

  test("an agent's Open assigned count goes up when a ticket is assigned to them", async ({ page }) => {
    test.setTimeout(150_000);
    await signIn(page, "alex");
    const id = await createTicket(page, {
      subject: `Assign to Sam ${stamp()}`,
      description: "Please have an agent look at this one.",
    });
    await signOut(page);

    await signIn(page, "admin");
    const assignedCell = async () => {
      await gotoReady(page, "/admin/admins");
      // Columns: Name, Role, Status, Joined, Open assigned, Actions.
      const cell = page.locator("tr", { hasText: "Sam Okafor" }).locator("td").nth(4);
      return Number(await cell.textContent());
    };
    const before = await assignedCell();
    await expect(page.locator("th", { hasText: "Open assigned" })).toBeVisible();

    await gotoReady(page, `/admin/tickets/${id}`);
    const assignee = page.locator("#assignee");
    await assignee.selectOption({ label: "Sam Okafor" });
    await expect(assignee).not.toHaveValue("", { timeout: 20_000 });
    await expect(assignee).toBeEnabled({ timeout: 20_000 });

    expect(await assignedCell()).toBe(before + 1);
  });

  test("a customer can be made an agent, then an admin, then removed", async ({ page }) => {
    test.setTimeout(150_000);
    // Own account: changing a seeded user's role leaks into other tests.
    const name = `Promote Me ${stamp()}`;
    const email = `promote-${stamp()}@example.com`;
    await gotoReady(page, "/sign-up");
    await page.locator("#signup-name").fill(name);
    await page.locator("#signup-email").fill(email);
    await page.locator("#signup-password").fill("promote-me-password-1");
    await submitSignUpForm(page.getByRole("button", { name: /create account/i }));
    await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
    await signOut(page);

    await signIn(page, "admin");

    // Users → Make agent.
    await page.goto("/admin/users");
    await page.getByRole("button", { name: `Make ${name} an agent` }).click();
    await page.getByRole("button", { name: "Make agent" }).last().click();
    await expect(page.getByText("Added to the team")).toBeVisible({ timeout: 20_000 });

    // Team → Make admin.
    await page.goto("/admin/admins");
    const row = page.locator("tr", { hasText: name });
    await expect(row).toContainText("Agent");
    await row.getByRole("button", { name: `Make ${name} an admin` }).click();
    await expect(row).toContainText("Admin", { timeout: 20_000 });

    // Team → Remove: back to being a customer.
    await row.getByRole("button", { name: `Remove ${name} from the team` }).click();
    await page.getByRole("button", { name: "Remove from team" }).click();
    await expect(page.locator("tr", { hasText: name })).toHaveCount(0, { timeout: 20_000 });

    await page.goto("/admin/users");
    await expect(page.locator("tr", { hasText: name })).toBeVisible();
  });

  test("the owner cannot delete their own account", async ({ page }) => {
    await signIn(page, "admin");
    await page.goto("/admin/profile");
    await page.getByRole("button", { name: "Delete account" }).click();
    await page.locator("#delete-password").fill("handly-demo-2026");
    await page.getByRole("button", { name: "Permanently delete account" }).click();
    await expect(page.getByText(/own this workspace/i)).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/admin\/profile/);
  });
});

test.describe("activity", () => {
  test("the owner filters workspace activity by person; My activity shows only their own", async ({ page }) => {
    await signIn(page, "admin");

    await gotoReady(page, "/admin/activity");
    await expect(page.getByRole("heading", { name: "Workspace activity", level: 1 })).toBeVisible();
    await page.getByLabel("Show activity for").selectOption({ label: "Alex Rivera" });
    await page.getByRole("button", { name: "Show", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/activity\?person=/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Workspace activity");
    // Every entry left is Alex's.
    const entries = page.locator("main section ol > li");
    const count = await entries.count();
    for (let i = 0; i < count; i++) await expect(entries.nth(i)).toContainText("Alex Rivera");

    await gotoReady(page, "/admin/my-activity");
    await expect(page.getByRole("heading", { name: "My activity", level: 1 })).toBeVisible();
    // Only the owner's own entries: none of Alex's tickets.
    await expect(page.locator("main")).not.toContainText("Alex Rivera");
  });
});

test.describe("people tables", () => {
  test("the owner searches users and the team by name or email, and picks a page size", async ({ page }) => {
    await signIn(page, "admin");

    // Users: search by email finds the customer, a nonsense search finds nobody.
    await gotoReady(page, "/admin/users");
    await page.getByRole("searchbox", { name: /search users/i }).fill("brightpath");
    await page.getByRole("button", { name: "Search", exact: true }).last().click();
    await expect(page).toHaveURL(/\/admin\/users\?q=brightpath/);
    await expect(page.locator("main tbody tr")).toHaveCount(1);
    await expect(page.locator("main tbody")).toContainText("alex@brightpath.io");

    await gotoReady(page, "/admin/users?q=nobody-has-this-name");
    await expect(page.getByRole("heading", { name: /No users match/ })).toBeVisible();

    // Picking a page size applies at once and is kept in the address.
    await gotoReady(page, "/admin/users");
    await page.getByLabel("Show").selectOption("50");
    await expect(page).toHaveURL(/size=50/);

    // Team: search by name.
    await gotoReady(page, "/admin/admins");
    await page.getByRole("searchbox", { name: /search teammates/i }).fill("Sam");
    await page.getByRole("button", { name: "Search", exact: true }).last().click();
    await expect(page.locator("main tbody tr")).toHaveCount(1);
    await expect(page.locator("main tbody")).toContainText("Sam Okafor");
  });
});
