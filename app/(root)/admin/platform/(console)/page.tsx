import Link from "next/link";
import { ArrowUpRight, Building2, ScrollText } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { AuditDescription } from "@/components/platform/audit-description";
import { OrganizationStatusBadge } from "@/components/platform/status-badge";
import { getPlatformOverview } from "@/lib/data/dal/platform";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  organizationPath,
  PLATFORM_ACTIVITY,
  PLATFORM_MESSAGES,
  PLATFORM_MY_ACTIVITY,
  PLATFORM_ORGANIZATIONS,
} from "@/lib/platform-paths";
import { getRootDomain, tenantOrigin } from "@/lib/tenant-host";

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The console's landing page: the platform at a glance. Counts only, never ticket content. */
export default async function PlatformOverviewPage() {
  const overview = await getPlatformOverview();
  const rootDomain = getRootDomain();
  const { organizations: orgs } = overview;
  const mine = overview.recentScope === "mine";

  const stats = [
    {
      label: "Organisations",
      value: orgs.total,
      hint: `${orgs.active} active, ${orgs.suspended} suspended`,
      href: PLATFORM_ORGANIZATIONS,
      tone: "text-foreground",
    },
    {
      label: "New this week",
      value: orgs.newThisWeek,
      hint: "Sign-ups in the last 7 days",
      href: PLATFORM_ORGANIZATIONS,
      tone: "text-info",
    },
    {
      label: "Open tickets",
      value: overview.tickets.open,
      hint: `Of ${overview.tickets.total} in all workspaces`,
      href: PLATFORM_ORGANIZATIONS,
      tone: "text-foreground",
    },
    {
      label: "Unhandled messages",
      value: overview.unhandledMessages,
      hint: "From the contact form",
      href: PLATFORM_MESSAGES,
      tone: overview.unhandledMessages > 0 ? "text-danger" : "text-foreground",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description={`Handly across every workspace. ${plural(overview.staff.admins, "admin")} and ${plural(
          overview.staff.managers,
          "manager",
        )} on the platform team.`}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="group">
            <Card className="h-full p-4 transition group-hover:border-border-strong group-hover:shadow-md">
              <p className="text-[13px] font-medium text-muted-foreground">{s.label}</p>
              <p className={`mt-2 font-mono text-3xl font-semibold ${s.tone}`}>{s.value}</p>
              <p className="mt-1 flex items-center gap-1 text-[13px] text-subtle-foreground">
                {s.hint}
                <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
              </p>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle>Newest organisations</CardTitle>
            <Link href={PLATFORM_ORGANIZATIONS} className="text-sm font-medium text-primary hover:underline underline-offset-4">
              View all
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {overview.newest.length === 0 ? (
              <EmptyState icon={Building2} title="No organisations yet" description="Sign-ups on /register appear here." />
            ) : (
              <ul className="divide-y divide-border">
                {overview.newest.map((org) => (
                  <li key={org.id} className="flex items-center gap-3 px-4 py-3 md:px-6">
                    <div className="min-w-0 flex-1">
                      <Link
                        href={organizationPath(org.id)}
                        className="font-medium text-foreground hover:underline underline-offset-4"
                      >
                        {org.name}
                      </Link>
                      <span className="block truncate font-mono text-[12px] text-muted-foreground">
                        {new URL(tenantOrigin(org.slug, rootDomain)).host}
                      </span>
                    </div>
                    <span className="hidden text-[13px] text-muted-foreground sm:inline">{formatDate(org.createdAt)}</span>
                    <OrganizationStatusBadge status={org.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle>{mine ? "My recent activity" : "Recent activity"}</CardTitle>
            <Link
              href={mine ? PLATFORM_MY_ACTIVITY : PLATFORM_ACTIVITY}
              className="text-sm font-medium text-primary hover:underline underline-offset-4"
            >
              {mine ? "My activity" : "Platform activity"}
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {overview.recent.length === 0 ? (
              <EmptyState
                icon={ScrollText}
                title="Nothing yet"
                description={mine ? "Changes you make appear here." : "Platform events appear here."}
              />
            ) : (
              <ol className="divide-y divide-border">
                {overview.recent.map((entry) => (
                  <li key={entry.id} className="px-4 py-3 text-sm md:px-6">
                    <AuditDescription entry={entry} mine={mine} />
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
