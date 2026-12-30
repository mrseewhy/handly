import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { getRootDomain, parseHost, rootOrigin } from "@/lib/tenant-host";

/**
 * Search engines may index the main site only. Workspaces are private help
 * desks, on their subdomain or their own domain, so there everything is closed.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  // The host first: it makes this run per request, never at build time, when
  // ROOT_DOMAIN may not be set.
  const host = (await headers()).get("host");
  const root = getRootDomain();
  if (parseHost(host, root).kind !== "root") {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/dev/"] },
    sitemap: `${rootOrigin(root)}/sitemap.xml`,
  };
}
