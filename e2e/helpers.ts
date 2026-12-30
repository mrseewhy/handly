import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

/**
 * Shared helpers for the E2E suite.
 *
 * Signing in through the real form is deliberate: it is the path a user takes,
 * and it proves the session cookie the rest of each test depends on.
 */

/** The root domain of the app under test (marketing, workspace finder). */
export const ROOT_URL = "http://localhost:3300";

/** The seeded workspace every other test runs in (playwright baseURL). */
export const TENANT_URL = "http://acme.localhost:3300";

/** The second seeded workspace, with its own people and tickets. */
export const GLOBEX_URL = "http://globex.localhost:3300";

export const USERS = {
  /** Acme's owner. */
  admin: { email: "admin@handly.app", password: "handly-demo-2026" },
  /** Acme's agent: staff, but cannot manage people. */
  agent: { email: "agent@handly.app", password: "handly-demo-2026" },
  /** Globex's owner. Sign in on GLOBEX_URL. */
  grace: { email: "grace@globex.test", password: "handly-demo-2026" },
  /** Globex's customer. Sign in on GLOBEX_URL. */
  priya: { email: "priya@example.com", password: "handly-demo-2026" },
  alex: { email: "alex@brightpath.io", password: "handly-demo-2026" },
  dana: { email: "dana@northwind.co", password: "handly-demo-2026" },
} as const;

/** Signs in via the UI and waits until the destination renders. */
/**
 * Waits until React has hydrated the current page (components/hydration-marker.tsx).
 * Typing into a form before then is silently ignored by React.
 */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === "true", null, {
    timeout: 60_000,
  });
}

/** page.goto, then wait for hydration: use before interacting with a form. */
export async function gotoReady(page: Page, url: string) {
  await page.goto(url);
  await waitForHydration(page);
}

export async function signIn(page: Page, who: keyof typeof USERS, origin = "") {
  await gotoReady(page, `${origin}/sign-in`);
  // By id, not label: the "Show password" toggle also matches /Password/.
  await page.locator("#signin-email").fill(USERS[who].email);
  await page.locator("#signin-password").fill(USERS[who].password);
  await page.getByRole("button", { name: /sign in/i }).click();
  // Sign-in redirects out of the auth layout. The dev server cold-compiles
  // routes, so the first sign-in of a run can take considerably longer.
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"), {
    timeout: 60_000,
  });
}

/**
 * Signs out through the real form.
 *
 * `context.clearCookies()` is not enough: the app holds the session in client
 * state, so the next sign-in raced and the previous user stayed active.
 */
export async function signOut(page: Page) {
  // Find whichever shell this user has. Visiting /admin as a customer lands on
  // /dashboard, which is fine: the button lives in both shells.
  const button = page.getByRole("button", { name: /sign out/i });

  for (const path of ["/dashboard", "/admin"]) {
    await page.goto(path);
    if ((await button.count()) > 0) break;
  }

  if ((await button.count()) === 0) return; // already signed out

  await button.click();

  // The action redirects to /sign-in. Poll for the outcome rather than pinning
  // one URL: a redirect chain can settle on "/" or an intermediate page.
  await expect
    .poll(async () => (await button.count()) === 0, { timeout: 60_000 })
    .toBe(true);

  await page.goto("/sign-in");
  await expect(page.locator("#signin-email")).toBeVisible({ timeout: 60_000 });
}

/**
 * Creates a ticket through the real form and returns its HND- id.
 * `description` must be at least 15 characters or client validation blocks submit.
 */
export async function createTicket(
  page: Page,
  opts: {
    subject: string;
    description: string;
    /** Required by the form's client validation. */
    category?: string;
    priority?: string;
  },
): Promise<string> {
  await gotoReady(page, "/dashboard/tickets/new");
  await page.getByLabel("Subject").fill(opts.subject);
  await page.getByLabel("Description").fill(opts.description);
  // Category is required: the form's `rules.choice` blocks submit without it.
  await page.getByLabel("Category").selectOption(opts.category ?? "other");
  if (opts.priority) await page.getByLabel("Priority").selectOption(opts.priority);
  await page.getByRole("button", { name: /submit ticket/i }).click();

  // The form does not navigate on success: it swaps itself for a confirmation
  // card showing the new id. Reading the id from the URL would always time out.
  await expect(page.getByText("Ticket created")).toBeVisible({ timeout: 60_000 });
  const shown = await page.getByText(/Your ticket is/).textContent();
  const id = /(HND-\d+)/.exec(shown ?? "")?.[1];
  if (!id) throw new Error(`no ticket id in confirmation: ${shown}`);
  return id;
}

/** Unique-ish suffix so repeated runs never collide on subject text. */
export function stamp(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e3)}`;
}

export async function expectHeading(page: Page, name: string | RegExp) {
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

/**
 * Fills a React-controlled field and waits until `ready` is enabled,
 * refilling if the first attempt landed before hydration and was ignored.
 */
export async function fillUntilEnabled(
  page: Page,
  field: string,
  value: string,
  ready: ReturnType<Page["getByRole"]>,
) {
  await waitForHydration(page);
  await expect(async () => {
    await page.locator(field).fill(value);
    await expect(ready).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
}

/** The origin of a workspace subdomain in the test server. */
export const workspaceUrl = (slug: string) => `http://${slug}.localhost:3300`;

/** Registers a new organisation on the root domain; returns its subdomain. */
export async function registerOrganization(page: Page, ownerName = "Olu Owner"): Promise<string> {
  const slug = `e2e-${stamp()}`;
  await gotoReady(page, `${ROOT_URL}/register`);
  await page.getByLabel("Organisation name").fill(`E2E Org ${slug}`);
  await page.getByLabel("Your Handly address").fill(slug);
  await page.getByLabel("Your name").fill(ownerName);
  await page.getByLabel("Work email").fill(`owner-${slug}@example.com`);
  await page.getByLabel("Password").fill("owner-password-123");
  await submitSignUpForm(page.getByRole("button", { name: "Create workspace" }));
  await page.waitForURL(`${workspaceUrl(slug)}/admin`, { timeout: 60_000 });
  return slug;
}

/** Signs in to the platform console (/admin/platform) on the root domain. Defaults to the seeded admin. */
export async function platformSignIn(page: Page, email = "platform@handly.app", password = "handly-demo-2026") {
  await gotoReady(page, `${ROOT_URL}/admin/platform/sign-in`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/**
 * Clicks a sign-up form's submit button and makes sure the click registered.
 *
 * The button turns on when the Turnstile widget delivers its token. For a few
 * milliseconds after that, while Turnstile's iframe finishes animating, the
 * browser can swallow a click: no click event reaches the page. A person
 * cannot click that fast; a test can. So this watches for the form's submit
 * event and clicks again only if none arrived, whatever the outcome of the
 * submission (success, or a refusal the test expects).
 */
export async function submitSignUpForm(button: Locator) {
  const page = button.page();
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __handlySubmitted?: boolean };
    w.__handlySubmitted = false;
    document.addEventListener("submit", () => (w.__handlySubmitted = true), { capture: true, once: true });
  });
  // Navigating away means the submission went through.
  const submitted = () =>
    page
      .evaluate(() => (window as unknown as { __handlySubmitted?: boolean }).__handlySubmitted !== false)
      .catch(() => true);
  await expect(async () => {
    if (!(await submitted())) await button.click({ timeout: 2_000 });
    await expect.poll(submitted, { timeout: 1_000 }).toBe(true);
  }).toPass({ timeout: 30_000 });
}

/** Reloads, then waits until React is running, before interacting again. */
export async function reloadReady(page: Page) {
  await page.reload();
  await waitForHydration(page);
}

/** An email in the test server's outbox (lib/email/send.ts). */
export interface OutboxEmail {
  to: string;
  tag: string;
  subject: string;
  text: string;
}

/** Emails sent to `to`, newest first. */
export async function emailsTo(request: APIRequestContext, to: string): Promise<OutboxEmail[]> {
  return (await request.get(`${ROOT_URL}/api/dev/emails?to=${encodeURIComponent(to)}`)).json();
}

/** The newest email of `tag` sent to `to` that mentions `containing`, waiting for it to arrive. */
export async function waitForEmail(
  request: APIRequestContext,
  to: string,
  tag: string,
  containing = "",
): Promise<OutboxEmail> {
  let found: OutboxEmail | undefined;
  await expect
    .poll(
      async () => {
        found = (await emailsTo(request, to)).find((e) => e.tag === tag && `${e.subject}\n${e.text}`.includes(containing));
        return Boolean(found);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return found!;
}
