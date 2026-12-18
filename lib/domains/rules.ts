import { hostnameOf } from "../tenant-host.ts";

/**
 * Custom domain rules (docs/multi-tenancy.md §14). Pure, so they are
 * unit-tested; storage and lookup live next to this file.
 *
 * A custom domain is an optional second address for a workspace, such as
 * receipts.acme.com next to acme.handly.com. The company proves it controls
 * the hostname by pointing it at Handly with a CNAME record.
 */

/** RFC 1123 label: letters, digits and inner hyphens, 1 to 63 characters. */
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

export type DomainCheck = { ok: true; hostname: string } | { ok: false; error: string };

/**
 * Validates a hostname a workspace wants to use.
 *
 * Rules:
 * - a real hostname (labels, a dotted name, not an IP address or URL);
 * - a subdomain such as support.acme.com, not a bare domain: bare domains
 *   cannot carry the CNAME record verification relies on;
 * - not under Handly's own domain, which belongs to workspaces' subdomains.
 *   Outside production, deeper names under localhost (desk.acme.localhost)
 *   are allowed, because browsers resolve them to this machine and they make
 *   the feature testable without real DNS.
 */
export function validateCustomDomain(
  input: string,
  rootDomain: string,
  options: { production?: boolean } = {},
): DomainCheck {
  const production = options.production ?? process.env.NODE_ENV === "production";
  let hostname = input.trim().toLowerCase();
  // Accept a pasted URL: "https://support.acme.com/x" → "support.acme.com".
  hostname = hostname.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0] ?? "";
  hostname = hostnameOf(hostname);

  const labels = hostname.split(".");
  if (!hostname || hostname.length > 253 || labels.some((l) => !LABEL.test(l))) {
    return { ok: false, error: "Enter a hostname such as support.yourcompany.com." };
  }
  if (labels.every((l) => /^\d+$/.test(l))) {
    return { ok: false, error: "Use a hostname, not an IP address." };
  }
  if (labels.length < 3) {
    return {
      ok: false,
      error: "Use a subdomain such as support.yourcompany.com, not the bare domain.",
    };
  }

  const root = hostnameOf(rootDomain);
  if (hostname === root || hostname.endsWith(`.${root}`)) {
    const devLocalhost = !production && root === "localhost" && labels.length >= 3;
    if (!devLocalhost) {
      return { ok: false, error: `Addresses under ${root} are reserved for workspaces.` };
    }
  }

  return { ok: true, hostname };
}

/**
 * The hostname workspaces point their CNAME record at: CUSTOM_DOMAIN_TARGET,
 * or custom.<root domain>.
 */
export function cnameTarget(rootDomain: string, configured = process.env.CUSTOM_DOMAIN_TARGET): string {
  return (configured?.trim() || `custom.${hostnameOf(rootDomain)}`).toLowerCase();
}

/** True when any CNAME record points at the target (trailing dots and case ignored). */
export function cnameMatches(records: string[], target: string): boolean {
  const want = target.toLowerCase().replace(/\.$/, "");
  return records.some((r) => r.toLowerCase().replace(/\.$/, "") === want);
}

export type DnsResult = { ok: true } | { ok: false; error: string };

/** Looks up CNAME records; injected so verification is testable without DNS. */
export type CnameResolver = (hostname: string) => Promise<string[]>;

/**
 * Checks that `hostname` points at Handly. Outside production, *.localhost
 * names pass without a lookup (browsers send them to this machine anyway).
 */
export async function verifyDomainDns(
  hostname: string,
  target: string,
  resolve: CnameResolver,
  options: { production?: boolean } = {},
): Promise<DnsResult> {
  const production = options.production ?? process.env.NODE_ENV === "production";
  if (!production && hostname.endsWith(".localhost")) return { ok: true };

  let records: string[];
  try {
    records = await resolve(hostname);
  } catch (error) {
    const code = (error as { code?: string }).code;
    return {
      ok: false,
      error:
        code === "ENODATA" || code === "ENOTFOUND"
          ? `No CNAME record found for ${hostname} yet. DNS changes can take a while to appear.`
          : `Could not look up ${hostname} (${code ?? "DNS error"}). Try again shortly.`,
    };
  }
  if (cnameMatches(records, target)) return { ok: true };
  return {
    ok: false,
    error: `${hostname} points at ${records.join(", ") || "nothing"}, not ${target}.`,
  };
}

/**
 * Host header value for a hostname, with the development server's port when
 * the root domain has one (desk.acme.localhost → desk.acme.localhost:3000).
 */
export function hostWithRootPort(hostname: string, rootDomain: string): string {
  const port = rootDomain.match(/:(\d+)$/)?.[1];
  return port ? `${hostname}:${port}` : hostname;
}
