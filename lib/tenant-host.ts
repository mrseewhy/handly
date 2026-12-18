/**
 * Which app a request is for, decided from its host.
 *
 *   handly.com            root: marketing, workspace finder, (later) org sign-up
 *   www.handly.com        redirected to the root
 *   acme.handly.com       tenant "acme"
 *   anything else         not served (404)
 *
 * Pure functions only, so the proxy, the DAL and the unit tests share one
 * parser. The root domain is passed in; `getRootDomain()` reads it from the
 * environment for callers that need it.
 *
 * See docs/multi-tenancy.md §3–4.
 */

export type HostKind =
  | { kind: "root" }
  | { kind: "www" }
  | { kind: "tenant"; slug: string }
  | { kind: "invalid" };

/**
 * Subdomains no organisation may have: infrastructure names, names that look
 * like Handly itself, and names that invite phishing. Kept here so the proxy
 * and organisation sign-up reject exactly the same list.
 */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  // Infrastructure and app surfaces
  "www", "app", "api", "admin", "platform", "auth", "login", "logout", "signin",
  "sign-in", "signup", "sign-up", "register", "account", "accounts", "dashboard",
  "mail", "email", "smtp", "imap", "pop", "mx", "ns", "ns1", "ns2", "dns",
  "status", "static", "assets", "cdn", "media", "files", "uploads", "img",
  "dev", "staging", "stage", "test", "testing", "qa", "preview", "sandbox",
  "demo", "internal", "localhost",
  // Handly itself
  "handly", "help", "support", "docs", "blog", "about", "pricing", "billing",
  "security", "legal", "terms", "privacy", "contact", "news", "careers",
  "root", "system", "owner", "team", "staff", "official",
  // Common phishing targets
  "paypal", "stripe", "apple", "google", "microsoft", "amazon", "facebook",
  "meta", "bank", "secure", "verify", "wallet", "payment", "payments",
]);

export const SUBDOMAIN_MIN_LENGTH = 3;
export const SUBDOMAIN_MAX_LENGTH = 30;

/** a-z, 0-9 and single hyphens, never at either end. */
const SUBDOMAIN_FORMAT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type SubdomainCheck =
  | { ok: true; slug: string }
  | { ok: false; reason: string };

/**
 * Checks a subdomain an organisation asks for. Input is trimmed and
 * lowercased; the returned `slug` is the value to store. Uniqueness is the
 * database's job, not this function's.
 */
export function validateSubdomain(input: string): SubdomainCheck {
  const slug = input.trim().toLowerCase();

  if (slug.length < SUBDOMAIN_MIN_LENGTH || slug.length > SUBDOMAIN_MAX_LENGTH) {
    return {
      ok: false,
      reason: `Use ${SUBDOMAIN_MIN_LENGTH} to ${SUBDOMAIN_MAX_LENGTH} characters.`,
    };
  }
  if (!SUBDOMAIN_FORMAT.test(slug)) {
    return {
      ok: false,
      reason: "Use lowercase letters, numbers and single hyphens, not at the start or end.",
    };
  }
  if (RESERVED_SUBDOMAINS.has(slug)) {
    return { ok: false, reason: "That subdomain is reserved." };
  }
  return { ok: true, slug };
}

/** Lowercases, drops a trailing dot and the port: "Acme.Handly.com.:443" → "acme.handly.com". */
export function hostnameOf(host: string): string {
  let name = host.trim().toLowerCase();
  // IPv6 literals ("[::1]:3000") are never a valid tenant or root here, but
  // must not have their colons mistaken for a port separator.
  if (name.startsWith("[")) {
    const end = name.indexOf("]");
    return end === -1 ? name : name.slice(0, end + 1);
  }
  const colon = name.indexOf(":");
  if (colon !== -1) name = name.slice(0, colon);
  if (name.endsWith(".")) name = name.slice(0, -1);
  return name;
}

/**
 * Classifies a request's `host` header against the root domain.
 *
 * The port is ignored on both sides, so `ROOT_DOMAIN=localhost:3000` still
 * matches a dev server started on another port. Only one label is allowed
 * under the root: `a.b.handly.com` is invalid, never tenant "a.b".
 */
export function parseHost(host: string | null | undefined, rootDomain: string): HostKind {
  if (!host) return { kind: "invalid" };

  const name = hostnameOf(host);
  const root = hostnameOf(rootDomain);
  if (!name || !root) return { kind: "invalid" };

  if (name === root) return { kind: "root" };
  if (name === `www.${root}`) return { kind: "www" };

  const suffix = `.${root}`;
  if (!name.endsWith(suffix)) return { kind: "invalid" };

  const label = name.slice(0, -suffix.length);
  if (label.includes(".")) return { kind: "invalid" };

  const check = validateSubdomain(label);
  // validateSubdomain lowercases and trims; the label already is both, so a
  // valid result is the label itself.
  return check.ok ? { kind: "tenant", slug: check.slug } : { kind: "invalid" };
}

/** True for `localhost` and `*.localhost`, where the app is served over http. */
function isLocalHostname(name: string): boolean {
  return name === "localhost" || name.endsWith(".localhost");
}

/** "http" for local development, "https" everywhere else. */
export function protocolFor(rootDomain: string): "http" | "https" {
  return isLocalHostname(hostnameOf(rootDomain)) ? "http" : "https";
}

/** https://handly.com (or http://localhost:3000). */
export function rootOrigin(rootDomain: string): string {
  return `${protocolFor(rootDomain)}://${rootDomain.toLowerCase()}`;
}

/** https://acme.handly.com (or http://acme.localhost:3000). */
export function tenantOrigin(slug: string, rootDomain: string): string {
  return `${protocolFor(rootDomain)}://${slug}.${rootDomain.toLowerCase()}`;
}

const DEV_ROOT_DOMAIN = "localhost:3000";

/**
 * The configured root domain (host, with port when it is not the default).
 *
 * Read on use, not on import: `next build` imports every module and must not
 * fail when the variable exists only in the deployment environment. In
 * production a missing value is an error rather than a silent localhost.
 */
export function getRootDomain(): string {
  const value = process.env.ROOT_DOMAIN?.trim();
  if (value) return value.toLowerCase();
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "ROOT_DOMAIN is not set. Set it to the apex domain the app is served on, e.g. handly.com.",
    );
  }
  return DEV_ROOT_DOMAIN;
}
