import { StatusMessage } from "@/components/layout/status-page";
import { ButtonLink } from "@/components/ui/button";

export default function DashboardNotFound() {
  return (
    <StatusMessage
      title="Not found"
      detail="This ticket or page doesn't exist, or belongs to another account."
      actions={
        <>
          <ButtonLink href="/dashboard/tickets">
            My tickets
          </ButtonLink>
          <ButtonLink href="/dashboard/tickets/new" variant="secondary">
            Create ticket
          </ButtonLink>
        </>
      }
    />
  );
}
