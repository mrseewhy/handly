import { redirect } from "next/navigation";
import { getActor } from "@/lib/data/dal/session";
import { landingPathFor } from "@/lib/roles";

/**
 * `acme.handly.com/`: the workspace has no landing page of its own yet, so
 * send everyone to the right place for who they are.
 */
export default async function TenantHomePage() {
  const actor = await getActor();
  if (!actor) redirect("/sign-in");
  redirect(landingPathFor(actor.role));
}
