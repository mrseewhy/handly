import type { Metadata } from "next";
import { ShieldCheck, Users as UsersIcon } from "lucide-react";
import { listTeam } from "@/lib/data/dal/people";
import { listOpenInvitations } from "@/lib/data/dal/invitations";
import { InvitePanel } from "@/components/admin/invite-panel";
import { formatDate } from "@/lib/format";
import { Breadcrumbs } from "@/components/ui/breadcrumb";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { PeopleToolbar } from "@/components/admin/people-toolbar";
import { describeRange, parsePageSize, parseSearch } from "@/lib/pagination";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, Badge } from "@/components/ui/avatar";
import { TeamRowActions } from "@/components/admin/team-row-actions";
import { requirePeopleManagerPage } from "@/lib/data/dal/session";
import { roleLabel } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Team · Handly admin",
};

const statusBadge: Record<string, string> = {
  active: "text-success bg-success-subtle",
  invited: "text-warning bg-warning-subtle",
  suspended: "text-danger bg-danger-subtle",
};

/** The workspace's team: owner, admins and agents. Owner or admin only. */
export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; size?: string; page?: string }>;
}) {
  const viewer = await requirePeopleManagerPage();
  const params = await searchParams;
  const q = parseSearch(params.q);
  const size = parsePageSize(params.size);
  const [result, invitations] = await Promise.all([
    listTeam({ q, page: params.page, pageSize: size }),
    listOpenInvitations(),
  ]);
  const team = result.items;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team"
        description="Everyone who works this workspace's queue. Owners and admins also manage customers and the team."
      />

      <Breadcrumbs
        items={[
          { label: "Dashboard", href: "/admin" },
          { label: "Team" },
        ]}
      />

      <PeopleToolbar action="/admin/admins" q={q} size={size} noun="teammates" />

      {team.length === 0 && (
        <Card>
          <EmptyState
            icon={UsersIcon}
            title={`No teammates match “${q}”`}
            description="Try part of their name or email address."
          />
        </Card>
      )}

      {team.length > 0 && (
      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <caption className="sr-only">Team members</caption>
            <thead>
              <tr className="bg-surface-muted text-left text-xs font-semibold text-muted-foreground">
                <th scope="col" className="px-4 py-2.5">Name</th>
                <th scope="col" className="hidden px-4 py-2.5 md:table-cell">Role</th>
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="hidden px-4 py-2.5 lg:table-cell">Joined</th>
                <th scope="col" className="hidden px-4 py-2.5 lg:table-cell">Open assigned</th>
                <th scope="col" className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {team.map((admin) => (
                <tr key={admin.id} className="border-t border-border hover:bg-surface-muted">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-3">
                      <Avatar initials={admin.initials} size="md" online={admin.status === "active"} />
                      <span>
                        <span className="block font-medium">{admin.name}</span>
                        <span className="block text-[13px] text-muted-foreground">{admin.email}</span>
                      </span>
                    </span>
                  </td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    <span className="text-[13px]">{roleLabel(admin.role)}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Badge className={statusBadge[admin.status]}>
                      {admin.status === "invited" ? "Invite pending" : admin.status}
                    </Badge>
                  </td>
                  <td className="hidden px-4 py-3 text-[13px] text-muted-foreground lg:table-cell">
                    {admin.joinedAt && formatDate(admin.joinedAt)}
                  </td>
                  <td className="hidden px-4 py-3 font-mono text-[13px] tabular-nums text-muted-foreground lg:table-cell">
                    {admin.assignedCount ?? 0}
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex justify-end gap-1">
                      {/* Nobody changes the owner, or themselves. */}
                      {admin.role !== "owner" && admin.id !== viewer.id && (
                        <TeamRowActions
                          member={admin}
                          canTransferOwnership={viewer.role === "owner" && admin.role === "admin"}
                        />
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-subtle-foreground" aria-live="polite">
          {describeRange(result, "teammate", "teammates")}
          {q && ` matching “${q}”`}
        </p>
        <Pagination
          page={result}
          basePath="/admin/admins"
          query={{ q: q || undefined, size: size === 20 ? undefined : String(size) }}
        />
      </div>

      <InvitePanel invitations={invitations} />

      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <ShieldCheck className="h-4 w-4 text-success" aria-hidden />
        Team changes are recorded in the activity log.
      </p>
    </div>
  );
}
