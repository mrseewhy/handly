import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { getRootDomain, parseHost, rootOrigin } from "@/lib/tenant-host";

const PUBLIC_PATHS = ["", "/features", "/pricing", "/about", "/contact", "/register", "/privacy", "/terms"];

/** The main site's public pages. Empty on workspace hosts (see robots.ts). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The host first: it makes this run per request, never at build time, when
  // ROOT_DOMAIN may not be set.
  const host = (await headers()).get("host");
  const root = getRootDomain();
  if (parseHost(host, root).kind !== "root") return [];
  return PUBLIC_PATHS.map((path) => ({ url: `${rootOrigin(root)}${path}` }));
}
