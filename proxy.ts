import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { getRootDomain, hostnameOf, parseHost, protocolFor, rootOrigin } from "@/lib/tenant-host";
import { activeDomainForSlug, slugForCustomHost } from "@/lib/domains/lookup";
import {
  legacyPlatformRedirect,
  PLATFORM_HOME,
  PLATFORM_PUBLIC_PATHS,
  PLATFORM_SIGN_IN,
} from "@/lib/platform-paths";
import { hostWithRootPort } from "@/lib/domains/rules";

/**
 * Host routing and route protection (Next 16 `proxy.ts`; `middleware.ts` is
 * deprecated). See docs/multi-tenancy.md §4.1.
 *
 *   handly.com/...        served as is (marketing, sign-up, workspace finder,
 *                         platform console under /admin/platform)
 *   www.handly.com/...    redirected to handly.com
 *   acme.handly.com/x     rewritten to /t/acme/x; the browser URL is unchanged
 *                         (redirected to the custom domain while one is active)
 *   receipts.acme.com/x   an active custom domain: rewritten to /t/acme/x
 *   anything else         404
 *
 * Whether "acme" exists, or is suspended, is decided by the tenant layout and
 * the DAL (`requireTenant()`). The proxy reads the database only for custom
 * domains, through a short-lived cache (lib/domains/lookup.ts).
 *
 * The session check here is only a cheap gate that avoids rendering
 * dashboards for anonymous visitors. Real authorization happens again in the
 * DAL, because a cookie can be forged and roles can change mid-session.
 */

/** Internal segment that tenant routes live under; never reachable directly. */
const TENANT_SEGMENT = "/t";

const PROTECTED_PREFIXES = ["/dashboard", "/admin"];

function startsWithSegment(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function notFound(): NextResponse {
  return new NextResponse("Not found", { status: 404 });
}

/**
 * Serves a workspace: the anonymous gate, then the rewrite to /t/<slug>.
 * Shared by workspace subdomains and custom domains.
 */
function serveWorkspace(request: NextRequest, slug: string): NextResponse {
  const { pathname } = request.nextUrl;
  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie && PROTECTED_PREFIXES.some((p) => startsWithSegment(pathname, p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = "";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // Signed-in users are sent away from the auth pages by the pages
  // themselves (redirectIfSignedIn), which check the session for real. A
  // cookie alone is not enough: a deleted or expired session still leaves
  // one behind, and redirecting on it looped /sign-in ↔ /dashboard.

  // `acme.handly.com/t/globex/x` becomes `/t/acme/t/globex/x`, which
  // matches no route: the tenant in the path always comes from the host.
  const url = request.nextUrl.clone();
  url.pathname = `${TENANT_SEGMENT}/${slug}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url);
}

export async function proxy(request: NextRequest) {
  const rootDomain = getRootDomain();
  const rawHost = request.headers.get("host");
  const host = parseHost(rawHost, rootDomain);
  const { pathname, search } = request.nextUrl;

  switch (host.kind) {
    case "invalid": {
      // Not Handly's own domain: it may be a workspace's active custom domain
      // (docs/multi-tenancy.md §14). Anything else is not served.
      const slug = rawHost ? await slugForCustomHost(hostnameOf(rawHost)) : null;
      return slug ? serveWorkspace(request, slug) : notFound();
    }

    case "www":
      // Works in production. Under `next dev` it loops: the dev server builds
      // request.url from its own localhost:3000, so Next sees this redirect
      // as same-origin and rewrites Location to a relative "/path", keeping
      // the browser on www.localhost. Nobody uses www.localhost, so it is
      // left alone rather than worked around.
      return NextResponse.redirect(new URL(`${pathname}${search}`, rootOrigin(rootDomain)), 308);

    case "root":
      // Tenant routes are only reachable through a tenant host.
      if (startsWithSegment(pathname, TENANT_SEGMENT)) return notFound();

      // The console's old address: /platform/x moved to /admin/platform/x.
      {
        const moved = legacyPlatformRedirect(pathname);
        if (moved) return NextResponse.redirect(new URL(`${moved}${search}`, request.url), 308);
      }

      // The platform console: anonymous visitors go to its sign-in page.
      // (The console's own guard checks the session and the platform role.)
      if (
        startsWithSegment(pathname, "/admin") &&
        !PLATFORM_PUBLIC_PATHS.includes(pathname) &&
        !getSessionCookie(request)
      ) {
        const url = request.nextUrl.clone();
        url.pathname = PLATFORM_SIGN_IN;
        url.search = "";
        url.searchParams.set("next", pathname.startsWith(PLATFORM_HOME) ? pathname : PLATFORM_HOME);
        return NextResponse.redirect(url);
      }
      return NextResponse.next();

    case "tenant": {
      // A workspace with an active custom domain is served there: page
      // requests to its subdomain move to the main address. Only GET/HEAD, so
      // a form or server action in flight is never redirected mid-request.
      if (request.method === "GET" || request.method === "HEAD") {
        const domain = await activeDomainForSlug(host.slug);
        if (domain) {
          const target = `${protocolFor(rootDomain)}://${hostWithRootPort(domain, rootDomain)}${pathname}${search}`;
          return NextResponse.redirect(target, 308);
        }
      }
      return serveWorkspace(request, host.slug);
    }
  }
}

export const config = {
  matcher: [
    // Skip API routes (they resolve the host themselves), all Next internals
    // (static files, images, and the dev HMR socket, which a tenant rewrite
    // would break) and static assets. robots.txt and sitemap.xml read the host
    // themselves too; rewritten to a workspace they would be a 404.
    "/((?!api/|_next/|favicon.ico|robots.txt$|sitemap.xml$|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)",
  ],
};
