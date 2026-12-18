import Link from "next/link";
import type { AuditEntry } from "@/lib/data/dal/platform";
import { organizationPath } from "@/lib/platform-paths";
import { isPlatformRole, platformRoleLabel } from "@/lib/roles";

function roleName(value: unknown): string {
  return typeof value === "string" && isPlatformRole(value) ? platformRoleLabel(value).toLowerCase() : "staff";
}

/**
 * One audit entry as a sentence: "Pat Platform suspended acme: unpaid invoice",
 * "Pat Platform made Sam Lee a manager".
 */
export function AuditDescription({ entry, mine = false }: { entry: AuditEntry; mine?: boolean }) {
  const who = mine ? "You" : (entry.actorName ?? (entry.action === "org_created" ? "The owner" : "Someone"));
  const detail = entry.detail ?? {};
  const reason = typeof detail.reason === "string" ? detail.reason : null;
  const staffName = typeof detail.name === "string" ? detail.name : "a staff member";

  if (entry.action.startsWith("staff_")) {
    const role = roleName(detail.role);
    const what = {
      staff_invited: <>invited <span className="font-medium">{staffName}</span> as {role === "admin" ? "an" : "a"} {role}</>,
      staff_role_changed: <>made <span className="font-medium">{staffName}</span> {role === "admin" ? "an" : "a"} {role}</>,
      staff_suspended: <>suspended <span className="font-medium">{staffName}</span>&apos;s platform account</>,
      staff_restored: <>restored <span className="font-medium">{staffName}</span>&apos;s platform account</>,
    }[entry.action as "staff_invited" | "staff_role_changed" | "staff_suspended" | "staff_restored"];
    return (
      <span>
        <span className="font-medium">{who}</span> {what}
      </span>
    );
  }

  const verb = {
    org_created: "created",
    org_suspended: "suspended",
    org_restored: "restored",
    org_deleted: "deleted",
  }[entry.action as "org_created" | "org_suspended" | "org_restored" | "org_deleted"];

  // Deleted organisations have no page left to link to.
  const slug =
    entry.organizationId && entry.action !== "org_deleted" ? (
      <Link href={organizationPath(entry.organizationId)} className="font-mono text-[13px] hover:underline underline-offset-4">
        {entry.organizationSlug}
      </Link>
    ) : (
      <span className="font-mono text-[13px]">{entry.organizationSlug}</span>
    );

  return (
    <span>
      <span className="font-medium">{who}</span> {verb} {slug}
      {reason && <span className="text-muted-foreground">: {reason}</span>}
    </span>
  );
}
