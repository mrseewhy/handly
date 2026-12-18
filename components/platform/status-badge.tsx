import { Badge } from "@/components/ui/avatar";

/** Active / suspended badge for an organisation. */
export function OrganizationStatusBadge({ status }: { status: "active" | "suspended" }) {
  return status === "active" ? (
    <Badge className="bg-success-subtle text-success">Active</Badge>
  ) : (
    <Badge className="bg-danger-subtle text-danger">Suspended</Badge>
  );
}
