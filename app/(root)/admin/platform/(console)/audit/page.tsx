import { redirect } from "next/navigation";
import { PLATFORM_ACTIVITY } from "@/lib/platform-paths";

/** The audit log became Platform activity; old links still land there. */
export default function PlatformAuditRedirect() {
  redirect(PLATFORM_ACTIVITY);
}
