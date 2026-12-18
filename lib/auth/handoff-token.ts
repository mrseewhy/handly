import { createHash, randomBytes } from "node:crypto";

/**
 * Single-use sign-in tokens for moving someone into a workspace subdomain.
 *
 * Organisation sign-up happens on the root domain, but sessions are
 * host-only, so the root cannot set a cookie for acme.handly.com. Instead it
 * stores a short-lived token and redirects the browser to
 * acme.handly.com/api/auth/handoff?token=…, which consumes the token and
 * creates the session there (lib/auth/handoff-plugin.ts). Accepting a staff
 * invitation uses the same path. docs/multi-tenancy.md §5.4.
 *
 * Only a hash of the token is stored, so a database read never yields a
 * usable token. Pure module (no database access) so it is unit-testable.
 */

/** How long a handoff link stays valid. Long enough for a redirect, no longer. */
export const HANDOFF_TTL_MS = 2 * 60_000;

/** Verification-table identifier for a token. */
export function handoffIdentifier(token: string): string {
  return `handoff:${createHash("sha256").update(token).digest("hex")}`;
}

/** A new random token (256 bits, URL-safe). */
export function newHandoffToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The handoff URL on a workspace origin, with an optional in-app destination. */
export function handoffUrl(workspaceOrigin: string, token: string, to?: string): string {
  const url = new URL("/api/auth/handoff", workspaceOrigin);
  url.searchParams.set("token", token);
  if (to) url.searchParams.set("to", to);
  return url.toString();
}
