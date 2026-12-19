import Link from "next/link";
import { Building2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { OrganizationStatusBadge } from "@/components/platform/status-badge";
import { listOrganizations } from "@/lib/data/dal/platform";
import { formatDate } from "@/lib/format";
import { organizationPath } from "@/lib/platform-paths";
import { getRootDomain, tenantOrigin } from "@/lib/tenant-host";

/** Every organisation on the platform. */
export default async function PlatformOrganizationsPage() {
  const organizations = await listOrganizations();
  const rootDomain = getRootDomain();
  const suspended = organizations.filter((o) => o.status === "suspended").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organisations"
        description={`${organizations.length} organisation${organizations.length === 1 ? "" : "s"}${
          suspended ? `, ${suspended} suspended` : ""
        }.`}
      />

      <Card>
        <CardContent className="p-0">
          {organizations.length === 0 ? (
            <EmptyState icon={Building2} title="No organisations yet" description="Sign-ups on /register appear here." />
          ) : (
            <table className="w-full text-sm">
              <caption className="sr-only">Organisations</caption>
              <thead>
                <tr className="bg-surface-muted text-left text-xs font-semibold text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5">Organisation</th>
                  <th scope="col" className="hidden px-4 py-2.5 md:table-cell">Owner</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Users</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Tickets</th>
                  <th scope="col" className="hidden px-4 py-2.5 lg:table-cell">Created</th>
                  <th scope="col" className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {organizations.map((org) => (
                  <tr key={org.id} className="border-t border-border hover:bg-surface-muted">
                    <td className="px-4 py-3">
                      <Link
                        href={organizationPath(org.id)}
                        className="font-medium text-foreground hover:underline underline-offset-4"
                      >
                        {org.name}
                      </Link>
                      <span className="block font-mono text-[12px] text-muted-foreground">
                        {new URL(tenantOrigin(org.slug, rootDomain)).host}
                        {org.customDomain && (
                          <>
                            {" · "}
                            {org.customDomain}
                            {org.customDomainStatus === "pending" && " (pending)"}
                          </>
                        )}
                      </span>
                    </td>
                    <td className="hidden px-4 py-3 text-[13px] text-muted-foreground md:table-cell">
                      {org.ownerEmail ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{org.users}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{org.tickets}</td>
                    <td className="hidden px-4 py-3 text-[13px] text-muted-foreground lg:table-cell">
                      {formatDate(org.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <OrganizationStatusBadge status={org.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
