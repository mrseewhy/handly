import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { AuditDescription } from "@/components/platform/audit-description";
import { OrganizationActions } from "@/components/platform/organization-actions";
import { OrganizationStatusBadge } from "@/components/platform/status-badge";
import { getOrganization, requirePlatformStaffPage } from "@/lib/data/dal/platform";
import { formatDate, formatDateTime } from "@/lib/format";
import { canDeleteOrganizations } from "@/lib/roles";
import { PLATFORM_ORGANIZATIONS } from "@/lib/platform-paths";
import { getRootDomain, tenantOrigin } from "@/lib/tenant-host";

/**
 * One organisation: counts, suspension state and history, with suspend,
 * restore and (admins only) delete. Counts only: platform staff do not read tickets.
 */
export default async function PlatformOrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePlatformStaffPage();
  const { id } = await params;
  const org = await getOrganization(id);
  if (!org) notFound();

  const address = tenantOrigin(org.slug, getRootDomain());
  const facts: [string, React.ReactNode][] = [
    [
      "Address",
      <a key="a" href={address} className="font-mono text-primary hover:underline underline-offset-4">
        {new URL(address).host}
      </a>,
    ],
    [
      "Custom domain",
      org.customDomain
        ? `${org.customDomain} (${org.customDomainStatus === "active" ? "active" : "waiting for DNS"})`
        : "None",
    ],
    ["Owner", org.ownerEmail ?? "—"],
    ["Created", formatDate(org.createdAt)],
    ["People", `${org.users} (${org.staff} staff)`],
    ["Tickets", `${org.tickets} (${org.openTickets} open)`],
    ["AI today", `${org.aiCallsToday} of ${org.aiLimit} calls`],
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={org.name} backHref={PLATFORM_ORGANIZATIONS} backLabel="Organisations" actions={<OrganizationStatusBadge status={org.status} />} />

      {org.status === "suspended" && (
        <p role="status" className="rounded-md bg-danger-subtle px-4 py-3 text-sm text-danger">
          Suspended {org.suspendedAt ? formatDateTime(org.suspendedAt) : ""}
          {org.suspendedReason ? `: ${org.suspendedReason}` : ""}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card>
            <CardContent className="p-6">
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[13px] text-muted-foreground">{label}</dt>
                    <dd className="mt-0.5">{value}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>

          <OrganizationActions organization={org} canDelete={canDeleteOrganizations(actor.role)} />
        </div>

        <Card>
          <CardContent className="p-6">
            <h2 className="mb-3 text-sm font-medium">History</h2>
            {org.history.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No platform events yet.</p>
            ) : (
              <ol className="space-y-3 text-sm">
                {org.history.map((entry) => (
                  <li key={entry.id}>
                    <AuditDescription entry={entry} />
                    <span className="block text-[12px] text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
