import type { AuditEntry } from "@/lib/data/dal/platform";

/** One audit entry as a sentence: "Pat Platform suspended acme: unpaid invoice". */
export function AuditDescription({ entry }: { entry: AuditEntry }) {
  const who = entry.actorName ?? (entry.action === "org_created" ? "The owner" : "Someone");
  const reason = typeof entry.detail?.reason === "string" ? entry.detail.reason : null;
  const verb = {
    org_created: "created",
    org_suspended: "suspended",
    org_restored: "restored",
    org_deleted: "deleted",
  }[entry.action];

  return (
    <span>
      <span className="font-medium">{who}</span> {verb}{" "}
      <span className="font-mono text-[13px]">{entry.organizationSlug}</span>
      {reason && <span className="text-muted-foreground">: {reason}</span>}
    </span>
  );
}
