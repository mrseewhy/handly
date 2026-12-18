import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/ui/breadcrumb";
import { PageHeader } from "@/components/ui/page-header";
import { DomainSettings } from "@/components/admin/domain-settings";
import { db } from "@/lib/db";
import { requirePeopleManagerPage } from "@/lib/data/dal/session";
import { getTenant } from "@/lib/data/dal/tenant";
import { cnameTarget } from "@/lib/domains/rules";
import { getDomainForOrganization } from "@/lib/domains/store";
import { getRootDomain, protocolFor } from "@/lib/tenant-host";

export const metadata: Metadata = {
  title: "Custom domain · Handly admin",
};

/** The workspace's optional custom domain (docs/multi-tenancy.md §14). Owner or admin only. */
export default async function DomainPage() {
  const actor = await requirePeopleManagerPage();
  const [tenant, domain] = await Promise.all([getTenant(), getDomainForOrganization(db, actor.organizationId)]);
  const root = getRootDomain();
  const port = root.match(/:(\d+)$/)?.[1];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Custom domain"
        description="Serve your workspace at an address of your own, alongside its Handly address."
      />
      <Breadcrumbs items={[{ label: "Dashboard", href: "/admin" }, { label: "Custom domain" }]} />
      <DomainSettings
        domain={
          domain && {
            hostname: domain.hostname,
            status: domain.status,
            lastError: domain.lastError,
            lastCheckedAt: domain.lastCheckedAt?.toISOString() ?? null,
          }
        }
        target={cnameTarget(root)}
        subdomainHost={`${tenant?.slug}.${root}`}
        protocol={protocolFor(root)}
        portSuffix={port ? `:${port}` : ""}
      />
    </div>
  );
}
