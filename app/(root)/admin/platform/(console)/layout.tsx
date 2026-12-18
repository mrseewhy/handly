import type { Metadata } from "next";
import { connection } from "next/server";
import { PlatformShell } from "@/components/platform/platform-shell";
import { countUnhandledMessages, requirePlatformStaffPage } from "@/lib/data/dal/platform";
import { initialsFor } from "@/lib/data/dal/session";
import { canManagePlatformStaff, platformRoleLabel } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Platform · Handly",
  robots: { index: false },
};

/**
 * The platform console (docs/multi-tenancy.md §10): root domain only,
 * platform staff only (admins and managers). Organisations, the marketing
 * site's contact messages, staff and the audit log. No workspace's tickets
 * are reachable from here.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const actor = await requirePlatformStaffPage();
  const unhandled = await countUnhandledMessages();

  return (
    <PlatformShell
      user={{
        name: actor.name,
        initials: initialsFor(actor.name),
        roleLabel: platformRoleLabel(actor.role),
        managesStaff: canManagePlatformStaff(actor.role),
      }}
      unhandledMessages={unhandled}
    >
      {children}
    </PlatformShell>
  );
}
