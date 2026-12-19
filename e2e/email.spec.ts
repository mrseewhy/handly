import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { gotoReady, registerOrganization, ROOT_URL, signIn, stamp, submitSignUpForm, TENANT_URL, workspaceUrl } from "./helpers";

/**
 * Emails and email confirmation. The e2e server uses the local "outbox"
 * sender (lib/email/send.ts); /api/dev/emails is the inbox these tests read.
 */

interface OutboxEmail {
  to: string;
  tag: string;
  subject: string;
  text: string;
}

/** The newest email of `tag` sent to `to`, waiting for it to arrive. */
async function waitForEmail(request: APIRequestContext, to: string, tag: string): Promise<OutboxEmail> {
  let found: OutboxEmail | undefined;
  await expect
    .poll(
      async () => {
        const emails = (await (await request.get(`${ROOT_URL}/api/dev/emails?to=${encodeURIComponent(to)}`)).json()) as OutboxEmail[];
        found = emails.find((e) => e.tag === tag);
        return Boolean(found);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return found!;
}

/** The URL after "<label>: " in an email's text version. */
function linkIn(email: OutboxEmail): string {
  const match = email.text.match(/: (https?:\/\/\S+)/);
  if (!match) throw new Error(`no link in ${email.subject}`);
  return match[1];
}

async function signUpCustomer(page: Page, email: string) {
  await gotoReady(page, `${TENANT_URL}/sign-up`);
  await page.locator("#signup-name").fill("Cora Confirm");
  await page.locator("#signup-email").fill(email);
  await page.locator("#signup-password").fill("cora-confirm-pass-1");
  await submitSignUpForm(page.getByRole("button", { name: /create account/i }));
  await page.waitForURL(`${TENANT_URL}/dashboard`, { timeout: 30_000 });
}

test.describe("email confirmation", () => {
  test("a new customer confirms their email before opening a ticket", async ({ page, request }) => {
    test.setTimeout(150_000);
    const email = `confirm-${stamp()}@example.com`;
    await signUpCustomer(page, email);

    // Unconfirmed: a banner, and opening a ticket is refused.
    await expect(page.getByText(/Confirm your email address/)).toBeVisible();
    await gotoReady(page, `${TENANT_URL}/dashboard/tickets/new`);
    await page.getByLabel("Subject").fill("Before confirming my email");
    await page.getByLabel("Description").fill("This should be refused until the address is confirmed.");
    await page.getByLabel("Category").selectOption("other");
    await page.getByRole("button", { name: /submit ticket/i }).click();
    await expect(page.getByText(/Confirm your email address before opening a ticket/).first()).toBeVisible({
      timeout: 30_000,
    });

    // The confirmation email was sent on sign-up, for this workspace.
    const message = await waitForEmail(request, email, "verify-email");
    expect(message.subject).toBe("Confirm your email for Acme");
    const link = linkIn(message);
    expect(link.startsWith(`${TENANT_URL}/api/auth/verify-email?`)).toBe(true);

    // Following it confirms the address; the banner goes and tickets open.
    await page.goto(link);
    await page.waitForURL(`${TENANT_URL}/dashboard`, { timeout: 30_000 });
    await expect(page.getByText(/Confirm your email address/)).toHaveCount(0);

    await gotoReady(page, `${TENANT_URL}/dashboard/tickets/new`);
    await page.getByLabel("Subject").fill("After confirming my email");
    await page.getByLabel("Description").fill("Now that the address is confirmed this should go through.");
    await page.getByLabel("Category").selectOption("other");
    await page.getByRole("button", { name: /submit ticket/i }).click();
    await expect(page.getByText("Ticket created")).toBeVisible({ timeout: 60_000 });
  });

  test("the banner sends a new confirmation link", async ({ page, request }) => {
    const email = `resend-${stamp()}@example.com`;
    await signUpCustomer(page, email);
    await waitForEmail(request, email, "verify-email");

    await page.getByRole("button", { name: "Send a new link" }).click();
    await expect(page.getByRole("button", { name: "Sent" })).toBeVisible({ timeout: 30_000 });

    await expect
      .poll(async () => {
        const emails = (await (await request.get(`${ROOT_URL}/api/dev/emails?to=${encodeURIComponent(email)}`)).json()) as OutboxEmail[];
        return emails.filter((e) => e.tag === "verify-email").length;
      })
      .toBe(2);
  });
});

test.describe("owner email confirmation", () => {
  test("a new workspace's owner is emailed a confirmation link that opens on their workspace", async ({ page, request }) => {
    test.setTimeout(150_000);
    const slug = await registerOrganization(page, "Ola Owner");
    // Staff wording: confirming isn't about opening tickets for them.
    await expect(page.getByText(/so password resets and notices reach you/)).toBeVisible();

    const email = await waitForEmail(request, `owner-${slug}@example.com`, "verify-email");
    expect(email.text).toContain(`E2E Org ${slug} on Handly`);
    const link = linkIn(email);
    expect(link.startsWith(workspaceUrl(slug))).toBe(true);

    await page.goto(link);
    await page.waitForURL(`${workspaceUrl(slug)}/admin`, { timeout: 30_000 });
    await expect(page.getByText(/Confirm your email address/)).toHaveCount(0);
  });
});

test.describe("emails sent by the app", () => {
  test("an invitation is emailed, and its link signs the new teammate in already confirmed", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(150_000);
    const email = `mailed-invite-${stamp()}@example.com`;
    await signIn(page, "admin");
    await gotoReady(page, `${TENANT_URL}/admin/admins`);
    await page.locator("#invite-email").fill(email);
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByText(/Invitation emailed to/)).toBeVisible({ timeout: 30_000 });
    const shownLink = await page.getByLabel("Invitation link").inputValue();

    const message = await waitForEmail(request, email, "invitation");
    expect(message.subject).toMatch(/invited you to Acme on Handly/);
    expect(linkIn(message)).toBe(shownLink);

    const context = await browser.newContext();
    const invitee = await context.newPage();
    await gotoReady(invitee, linkIn(message));
    await invitee.getByLabel("Your name").fill("Mia Mailed");
    await invitee.getByLabel("Choose a password").fill("mailed-invite-pass-1");
    await invitee.getByRole("button", { name: "Join the team" }).click();
    await invitee.waitForURL(`${TENANT_URL}/admin`, { timeout: 60_000 });
    // Following an emailed link proves the inbox: no confirmation needed.
    await expect(invitee.getByText(/Confirm your email address/)).toHaveCount(0);
    await context.close();
  });

  test("a password reset emails a link back to the same workspace", async ({ page, request }) => {
    await gotoReady(page, `${TENANT_URL}/forgot-password`);
    await page.locator("#reset-email").fill("dana@northwind.co");
    await page.getByRole("button", { name: /send reset link/i }).click();

    const message = await waitForEmail(request, "dana@northwind.co", "password-reset");
    expect(message.subject).toBe("Reset your Acme password");
    const link = linkIn(message);
    expect(link.startsWith(`${TENANT_URL}/api/auth/reset-password/`)).toBe(true);

    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible({ timeout: 30_000 });
  });
});
