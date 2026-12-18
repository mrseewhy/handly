import type { Metadata } from "next";
import { ShieldCheck, UserPlus } from "lucide-react";
import { listTeam } from "@/lib/data/dal/people";
import { formatDate } from "@/lib/format";
import { Breadcrumbs } from "@/components/ui/breadcrumb";
import { PageHeader } from "@/components/ui/page-header";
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
export default async function TeamPage() {
  const viewer = await requirePeopleManagerPage();
  const team = await listTeam();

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

      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <caption className="sr-only">Team members</caption>
            <thead>
              <tr className="bg-surface-muted text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-4 py-2.5">Name</th>
                <th scope="col" className="hidden px-4 py-2.5 md:table-cell">Role</th>
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="hidden px-4 py-2.5 lg:table-cell">Joined</th>
                <th scope="col" className="hidden px-4 py-2.5 lg:table-cell">Assigned</th>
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
                    {admin.ticketCount}
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex justify-end gap-1">
                      {/* Nobody changes the owner, or themselves. */}
                      {admin.role !== "owner" && admin.id !== viewer.id && (
                        <TeamRowActions member={admin} />
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Staff invitations arrive in step 5 of docs/multi-tenancy.md. */}
      <Card>
        <CardContent className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary-subtle text-primary">
            <UserPlus className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-medium">Adding teammates</p>
            <p className="text-[13px] text-muted-foreground">
              Email invitations are coming. For now, anyone with an account in this workspace can be
              made an agent from the Users page, then an admin here.
            </p>
          </div>
        </CardContent>
      </Card>

      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <ShieldCheck className="h-4 w-4 text-success" aria-hidden />
        Team changes are recorded in the activity log.
      </p>
    </div>
  );
}
