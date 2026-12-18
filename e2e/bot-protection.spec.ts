import { expect, test } from "@playwright/test";
import { gotoReady, ROOT_URL, TENANT_URL } from "./helpers";

/**
 * Cloudflare Turnstile on sign-up (lib/turnstile). The e2e server uses
 * Cloudflare's always-pass test keys, so the widget issues a token by itself;
 * every sign-up in the rest of the suite also goes through it. The rules
 * that refuse bad tokens are unit-tested (tests/turnstile.test.ts), because
 * the test secret accepts any token.
 */

for (const [name, url, button] of [
  ["organisation sign-up", `${ROOT_URL}/register`, "Create workspace"],
  ["workspace sign-up", `${TENANT_URL}/sign-up`, "Create account"],
] as const) {
  test(`${name} carries a Turnstile token before it can be submitted`, async ({ page }) => {
    await gotoReady(page, url);
    // Turnstile draws its iframe inside a closed shadow root, out of reach of
    // locators; the token landing in the form is what shows the widget ran.
    await expect(page.locator('form input[name="cf-turnstile-response"]')).not.toHaveValue("", { timeout: 30_000 });
    await expect(page.getByRole("button", { name: button })).toBeEnabled();
  });
}
