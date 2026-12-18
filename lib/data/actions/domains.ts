"use server";

import { randomUUID } from "node:crypto";
import { resolveCname } from "node:dns/promises";
import { forgetAuthFor } from "@/lib/auth";
import { db } from "@/lib/db";
import { activityLog, organizations } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { requirePeopleManager } from "@/lib/data/dal/session";
import { revalidateTenantPath } from "@/lib/data/revalidate";
import { clearDomainCache } from "@/lib/domains/lookup";
import { cnameTarget, validateCustomDomain, verifyDomainDns } from "@/lib/domains/rules";
import { addDomain, getDomainForOrganization, recordDomainCheck, removeDomain } from "@/lib/domains/store";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { getRootDomain, tenantOrigin } from "@/lib/tenant-host";
import type { ActionResult } from "@/lib/data/actions/tickets";

/**
 * Custom domain management for a workspace (docs/multi-tenancy.md §14).
 * Owner or admin only. Any change clears the routing cache in this process
 * and rebuilds the workspace's auth instance, so the new address is accepted
 * (or refused) straight away.
 */

async function log(actor: { id: string; name: string; organizationId: string }, action: string, hostname: string) {
  await db.insert(activityLog).values({
    id: randomUUID(),
    organizationId: actor.organizationId,
    actorId: actor.id,
    actorName: actor.name,
    kind: "admin",
    action,
    target: hostname,
    href: "/admin/domain",
    createdAt: new Date(),
  });
}

function afterChange(organizationId: string) {
  clearDomainCache();
  forgetAuthFor(organizationId);
}

/** The workspace's subdomain address, where it lives without a custom domain. */
async function subdomainOrigin(organizationId: string): Promise<string> {
  const [org] = await db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  return tenantOrigin(org?.slug ?? "", getRootDomain());
}

export async function addCustomDomain(input: string): Promise<ActionResult<{ hostname: string }>> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return { ok: false, error: "Only owners and admins can change the workspace's domain." };
  }

  const check = validateCustomDomain(input, getRootDomain());
  if (!check.ok) return check;

  const result = await addDomain(db, actor.organizationId, check.hostname);
  if (!result.ok) return result;

  await log(actor, "added the custom domain", check.hostname);
  afterChange(actor.organizationId);
  await revalidateTenantPath("/admin/domain");
  return { ok: true, data: { hostname: check.hostname } };
}

/** Looks for the CNAME record now; activates the domain when it is there. */
export async function checkCustomDomain(): Promise<
  ActionResult<{ active: boolean; error: string | null; hostname: string; subdomainOrigin: string }>
> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return { ok: false, error: "Only owners and admins can change the workspace's domain." };
  }

  const limit = await rateLimit(await clientKey("check-domain"), { limit: 20, windowMs: 5 * 60_000 });
  if (!limit.ok) return { ok: false, error: `Too many checks. Try again in ${limit.retryAfter}s.` };

  const domain = await getDomainForOrganization(db, actor.organizationId);
  if (!domain) return { ok: false, error: "There is no custom domain to check." };

  const dns = await verifyDomainDns(domain.hostname, cnameTarget(getRootDomain()), resolveCname);
  await recordDomainCheck(db, domain.id, dns);

  if (dns.ok && domain.status !== "active") await log(actor, "activated the custom domain", domain.hostname);
  if (!dns.ok && domain.status === "active") await log(actor, "lost DNS for the custom domain", domain.hostname);

  afterChange(actor.organizationId);
  await revalidateTenantPath("/admin/domain");
  return {
    ok: true,
    data: {
      active: dns.ok,
      error: dns.ok ? null : dns.error,
      hostname: domain.hostname,
      // When the check fails, the custom domain stops being served: a page
      // open on it needs somewhere to go.
      subdomainOrigin: await subdomainOrigin(actor.organizationId),
    },
  };
}

/** Removes the custom domain; the workspace is served on its subdomain again. */
export async function removeCustomDomain(): Promise<ActionResult<{ subdomainOrigin: string }>> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return { ok: false, error: "Only owners and admins can change the workspace's domain." };
  }

  const removed = await removeDomain(db, actor.organizationId);
  if (removed) await log(actor, "removed the custom domain", removed);

  afterChange(actor.organizationId);
  await revalidateTenantPath("/admin/domain");
  // The removed hostname no longer serves the workspace: a page open on it
  // moves to the subdomain (see DomainSettings).
  return { ok: true, data: { subdomainOrigin: await subdomainOrigin(actor.organizationId) } };
}
