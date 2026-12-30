import { StatusMessage } from "@/components/layout/status-page";
import { ButtonLink } from "@/components/ui/button";

export default function AdminNotFound() {
  return (
    <StatusMessage
      title="Not found"
      detail="This ticket or page doesn't exist in your workspace, or was removed."
      actions={
        <>
          <ButtonLink href="/admin/tickets">
            All tickets
          </ButtonLink>
          <ButtonLink href="/admin" variant="secondary">
            Dashboard
          </ButtonLink>
        </>
      }
    />
  );
}
