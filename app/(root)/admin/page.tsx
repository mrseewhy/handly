import { redirect } from "next/navigation";
import { PLATFORM_HOME } from "@/lib/platform-paths";

/** On the root domain, /admin is the platform console. Workspaces have their own /admin on their subdomain. */
export default function RootAdminPage() {
  redirect(PLATFORM_HOME);
}
