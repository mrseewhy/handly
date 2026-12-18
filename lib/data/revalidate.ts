import "server-only";

import { revalidatePath } from "next/cache";
import { getTenantSlug } from "@/lib/data/dal/tenant";

/**
 * `revalidatePath` for a tenant page, given the path the browser sees.
 *
 * proxy.ts rewrites `acme.handly.com/admin` to `/t/acme/admin`, and Next
 * matches revalidation against the rewrite's destination, so
 * `revalidatePath("/admin")` would refresh nothing. This maps the path onto
 * the current tenant's route, which also keeps one workspace's writes from
 * invalidating another workspace's pages.
 */
export async function revalidateTenantPath(path: string): Promise<void> {
  const slug = await getTenantSlug();
  if (!slug) return;
  revalidatePath(`/t/${slug}${path}`);
}
