import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/avatar";
import { InviteStaffForm, StaffRowActions } from "@/components/platform/staff-controls";
import { listPlatformStaff, requirePlatformAdminPage } from "@/lib/data/dal/platform";
import { formatDate } from "@/lib/format";
import { PLATFORM_STAFF } from "@/lib/platform-paths";
import { platformRoleLabel } from "@/lib/roles";

/** Platform staff: admins and managers. Admins only; managers are sent to the overview. */
export default async function PlatformStaffPage() {
  await requirePlatformAdminPage(PLATFORM_STAFF);
  const staff = await listPlatformStaff();
  const admins = staff.filter((m) => m.role === "platform_admin" && !m.suspended).length;
  const managers = staff.filter((m) => m.role === "platform_manager" && !m.suspended).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff"
        description={`${admins} admin${admins === 1 ? "" : "s"} and ${managers} manager${managers === 1 ? "" : "s"}. Managers run organisations and messages; admins also manage staff.`}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <caption className="sr-only">Platform staff</caption>
              <thead>
                <tr className="bg-surface-muted text-left text-xs font-semibold text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5">Person</th>
                  <th scope="col" className="hidden px-4 py-2.5 sm:table-cell">Role</th>
                  <th scope="col" className="hidden px-4 py-2.5 md:table-cell">Added</th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {staff.map((member) => (
                  <tr key={member.id} className="border-t border-border align-middle">
                    <td className="px-4 py-3">
                      <span className="block font-medium text-foreground">{member.name}</span>
                      <span className="block text-[13px] text-muted-foreground">{member.email}</span>
                      <span className="mt-1 flex flex-wrap gap-1.5">
                        {member.suspended && <Badge className="bg-danger-subtle text-danger">Suspended</Badge>}
                        {!member.hasPassword && !member.suspended && (
                          <Badge className="bg-warning-subtle text-warning">Invitation pending</Badge>
                        )}
                      </span>
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">{platformRoleLabel(member.role)}</td>
                    <td className="hidden px-4 py-3 text-[13px] text-muted-foreground md:table-cell">
                      {formatDate(member.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <StaffRowActions member={member} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <InviteStaffForm />
      </div>
    </div>
  );
}
