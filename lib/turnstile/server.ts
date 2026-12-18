import "server-only";

import { headers } from "next/headers";
import { hostnameOf } from "@/lib/tenant-host";
import { turnstileConfig, verifyTurnstile, type TurnstileAction } from "@/lib/turnstile/verify";

/** The message shown when the bot check fails, whatever the reason. */
export const BOT_CHECK_FAILED = "We could not confirm you are human. Please complete the check and try again.";

/**
 * Verifies a Turnstile token inside a server action, against the host the
 * request came in on. Logs why a check failed (never the token).
 */
export async function passesBotCheck(token: unknown, action: TurnstileAction): Promise<boolean> {
  const requestHeaders = await headers();
  const hostname = hostnameOf(requestHeaders.get("host") ?? "");
  const remoteip =
    requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || requestHeaders.get("x-real-ip") || undefined;

  const config = turnstileConfig();
  if (!config) console.error("[turnstile] TURNSTILE_SITE_KEY and TURNSTILE_SECRET must be set in production");

  const result = await verifyTurnstile({ token, action, hostname, remoteip }, config);
  if (!result.ok) console.warn(`[turnstile] ${action} on ${hostname} refused: ${result.reason}`);
  return result.ok;
}

/** The public site key for the widget, or null when production is not configured. */
export function turnstileSiteKey(): string | null {
  return turnstileConfig()?.siteKey ?? null;
}
