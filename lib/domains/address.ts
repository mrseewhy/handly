import { getRootDomain, protocolFor, tenantOrigin } from "@/lib/tenant-host";
import { activeDomainForSlug } from "@/lib/domains/lookup";
import { hostWithRootPort } from "@/lib/domains/rules";

/**
 * A workspace's main address: its active custom domain when it has one
 * (https://receipts.acme.com), otherwise its subdomain (https://acme.handly.com).
 * Links Handly hands out (invitations, sign-in handoffs, the workspace
 * finder) use this, so people land where the workspace actually lives.
 */
export async function workspaceOrigin(slug: string): Promise<string> {
  const root = getRootDomain();
  const domain = await activeDomainForSlug(slug);
  return domain ? `${protocolFor(root)}://${hostWithRootPort(domain, root)}` : tenantOrigin(slug, root);
}
