/**
 * Cloudflare Turnstile: bot checks on sign-up forms.
 *
 * The browser gets a single-use token from the widget; the server action
 * sends it to Cloudflare's siteverify endpoint and only continues when
 * Cloudflare says it is valid, for the expected action, issued on the host
 * the form was submitted from. Everything fails closed: a missing token, a
 * network error or an unexpected answer refuses the request.
 *
 * Configuration:
 * - TURNSTILE_SITE_KEY (public, rendered into the page) and TURNSTILE_SECRET.
 * - Outside production, when they are unset, Cloudflare's published test
 *   keys are used: the widget always passes and needs no Cloudflare account.
 *   Test-key results carry no real action or hostname, so those two checks
 *   are relaxed for them, outside production only.
 * - In production both keys are required, and a test-key result is refused,
 *   so a deployment can never run on test keys by accident.
 *
 * Pure module (the network call is injected) so it is unit-tested.
 */

/** Cloudflare's public test keys: always pass, visible widget. */
export const TEST_SITE_KEY = "1x00000000000000000000AA";
export const TEST_SECRET = "1x0000000000000000000000000000000AA";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The sign-up surfaces Turnstile protects, as sent in the widget's `action`. */
export type TurnstileAction = "register" | "signup";

export interface TurnstileConfig {
  siteKey: string;
  secret: string;
  production: boolean;
}

/** The keys to use, or null when production is missing them (sign-up must refuse). */
export function turnstileConfig(env: Record<string, string | undefined> = process.env): TurnstileConfig | null {
  const production = env.NODE_ENV === "production";
  const siteKey = env.TURNSTILE_SITE_KEY?.trim();
  const secret = env.TURNSTILE_SECRET?.trim();
  if (siteKey && secret) return { siteKey, secret, production };
  if (production) return null;
  return { siteKey: TEST_SITE_KEY, secret: TEST_SECRET, production };
}

export type TurnstileResult = { ok: true } | { ok: false; reason: string };

interface SiteverifyResponse {
  success?: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
  metadata?: { result_with_testing_key?: boolean };
}

export async function verifyTurnstile(
  input: {
    token: unknown;
    action: TurnstileAction;
    /** The hostname the form was submitted on (no port). */
    hostname: string;
    remoteip?: string;
  },
  config: TurnstileConfig | null,
  fetchImpl: typeof fetch = fetch,
): Promise<TurnstileResult> {
  if (!config) return { ok: false, reason: "Turnstile is not configured" };
  const { token } = input;
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return { ok: false, reason: "missing or malformed token" };
  }

  let result: SiteverifyResponse;
  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret: config.secret,
        response: token,
        ...(input.remoteip ? { remoteip: input.remoteip } : {}),
      }),
    });
    if (!response.ok) return { ok: false, reason: `siteverify responded ${response.status}` };
    result = (await response.json()) as SiteverifyResponse;
  } catch (error) {
    return { ok: false, reason: `siteverify unreachable: ${(error as Error).message}` };
  }

  if (result.success !== true) {
    return { ok: false, reason: `rejected: ${(result["error-codes"] ?? []).join(", ") || "unknown"}` };
  }

  const testing = result.metadata?.result_with_testing_key === true;
  if (testing) {
    // Test keys always pass and report a placeholder hostname and no action.
    return config.production ? { ok: false, reason: "test-key result in production" } : { ok: true };
  }

  if (result.action !== input.action) return { ok: false, reason: `unexpected action "${result.action}"` };
  if (result.hostname !== input.hostname) return { ok: false, reason: `unexpected hostname "${result.hostname}"` };
  return { ok: true };
}
