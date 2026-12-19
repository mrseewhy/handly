/**
 * Which Better Auth endpoints are reachable over HTTP.
 *
 * The app calls Better Auth from server actions (`auth.api.*`), which add the
 * rules Better Auth does not know about: Turnstile and rate limits on sign-up,
 * rate limits on sign-in and resets, "the owner cannot delete their account",
 * "no deleting with open tickets". Better Auth's HTTP endpoints skip all of
 * that, so /api/auth serves only the links people open from an email or a
 * redirect, and every other path is a 404. A new endpoint stays closed until
 * it is added here on purpose.
 *
 * Pure module so it is unit-tested.
 */

const BASE = "/api/auth";

/** GET paths, exact or with a single trailing segment (`/reset-password/<token>`). */
const EXACT_GET = new Set([
  `${BASE}/verify-email`, // the emailed confirmation link
  `${BASE}/handoff`, // sign-in after organisation sign-up or an accepted invitation
  `${BASE}/error`, // where Better Auth sends a failed link
]);
const TOKEN_GET_PREFIX = `${BASE}/reset-password/`; // the emailed reset link, which redirects to the form

export function isPublicAuthRequest(method: string, pathname: string): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (EXACT_GET.has(path)) return true;
  if (path.startsWith(TOKEN_GET_PREFIX)) {
    const token = path.slice(TOKEN_GET_PREFIX.length);
    return token.length > 0 && !token.includes("/");
  }
  return false;
}
