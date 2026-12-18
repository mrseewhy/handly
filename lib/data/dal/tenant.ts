import "server-only";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getAuthFor, type Auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { organizations, type OrganizationRow } from "@/lib/db/schema";
import { getRootDomain, hostnameOf, parseHost } from "@/lib/tenant-host";
import { slugForCustomHost } from "@/lib/domains/lookup";

/**
 * The organisation a request is for.
 *
 * The host is the only source of truth: `proxy.ts` rewrites
 * `acme.handly.com/x` to `/t/acme/x`, and the `[tenant]` route param is only
 * ever compared against what this module resolves, never trusted on its own.
 * See docs/multi-tenancy.md §4.3.
 */

export type Tenant = Pick<OrganizationRow, "id" | "slug" | "name" | "status">;

export class TenantSuspendedError extends Error {
  constructor(message = "This workspace is suspended.") {
    super(message);
    this.name = "TenantSuspendedError";
  }
}

/**
 * The tenant slug for the current request's host: a workspace subdomain, or
 * an active custom domain (docs/multi-tenancy.md §14). Null on the root
 * domain and unknown hosts.
 */
export async function getTenantSlug(): Promise<string | null> {
  const host = (await headers()).get("host");
  const parsed = parseHost(host, getRootDomain());
  if (parsed.kind === "tenant") return parsed.slug;
  if (parsed.kind === "invalid" && host) return slugForCustomHost(hostnameOf(host));
  return null;
}

/**
 * The organisation for this request, or null when the host is not a tenant or
 * no organisation has that subdomain. Includes suspended organisations, so
 * callers can tell "suspended" apart from "does not exist".
 */
export const getTenant = cache(async (): Promise<Tenant | null> => {
  const slug = await getTenantSlug();
  if (!slug) return null;

  const [row] = await db
    .select({
      id: organizations.id,
      slug: organizations.slug,
      name: organizations.name,
      status: organizations.status,
    })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);

  return row ?? null;
});

/**
 * The active organisation for this request.
 *
 * Unknown tenants are a 404 (the same answer as a reserved or malformed host,
 * so nothing distinguishes them). Suspended tenants throw: the tenant layout
 * shows the suspended page, and this stops server actions that are posted
 * directly.
 */
export async function requireTenant(): Promise<Tenant> {
  const tenant = await getTenant();
  if (!tenant) notFound();
  if (tenant.status !== "active") throw new TenantSuspendedError();
  return tenant;
}

/**
 * Better Auth for this request's workspace, or null outside an active one
 * (root domain, unknown subdomain, suspended workspace). Every auth call in
 * the app goes through this, so none can reach another workspace's accounts.
 */
export async function getWorkspaceAuth(): Promise<Auth | null> {
  const tenant = await getTenant();
  if (!tenant || tenant.status !== "active") return null;
  return getAuthFor({ id: tenant.id, slug: tenant.slug });
}
