import { StatusPage } from "@/components/layout/status-page";
import { ButtonLink } from "@/components/ui/button";

/**
 * Any address that matches nothing, on every host: the main site, a
 * workspace, or a subdomain no workspace has (app/t/[tenant]/layout.tsx).
 */
export default function NotFound() {
  return (
    <StatusPage
      title="Page not found"
      detail="There's nothing at this address. Check it for a typo, or start from the home page."
      actions={
        <>
          <ButtonLink href="/">
            Go to the home page
          </ButtonLink>
        </>
      }
    />
  );
}
