"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { organizations } from "@/lib/db/schema";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { getRootDomain, validateSubdomain } from "@/lib/tenant-host";
import { workspaceOrigin } from "@/lib/domains/address";

export type FindWorkspaceState = { error: string | null; value: string };

/**
 * Root-domain "Sign in": turns a subdomain into a redirect to that
 * workspace's own sign-in page. Sessions are per subdomain, so there is no
 * sign-in on the root itself for tenant users.
 *
 * Saying whether a workspace exists is fine: subdomains are public by nature
 * (anyone can try acme.handly.com). The rate limit only stops bulk probing.
 */
export async function findWorkspaceAction(
  _prev: FindWorkspaceState,
  formData: FormData,
): Promise<FindWorkspaceState> {
  const raw = String(formData.get("workspace") ?? "");
  // Accept a pasted host or URL ("acme.handly.com", "https://acme.handly.com/x").
  const value = raw.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[./:]/)[0] ?? "";

  const check = validateSubdomain(value);
  if (!check.ok) return { error: "Enter your workspace's subdomain, for example acme.", value: raw };

  const limit = await rateLimit(await clientKey("find-workspace"), { limit: 30, windowMs: 5 * 60_000 });
  if (!limit.ok) return { error: "Too many attempts. Wait a few minutes and try again.", value: raw };

  const [org] = await db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.slug, check.slug))
    .limit(1);

  if (!org) {
    return { error: `There is no workspace at ${check.slug}.${getRootDomain()}.`, value: raw };
  }

  redirect(`${await workspaceOrigin(org.slug)}/sign-in`);
}
