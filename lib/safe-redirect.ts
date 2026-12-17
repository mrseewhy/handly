/**
 * Validates a post-sign-in destination taken from the query string.
 *
 * Only same-origin paths are allowed. A prefix check alone is not enough:
 * browsers read `/\evil.com` (and tab/newline-padded variants) as
 * `//evil.com`, so the value is resolved against a placeholder origin and
 * rejected unless it stays on that origin.
 */
const PLACEHOLDER_ORIGIN = "http://handly.invalid";

export function safeRedirectPath(next: unknown): string | null {
  // A repeated `?next=` arrives as an array; only a single string is accepted.
  if (typeof next !== "string" || !next.startsWith("/")) return null;
  // Backslashes and control characters have no place in our own paths.
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return null;

  let url: URL;
  try {
    url = new URL(next, PLACEHOLDER_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
