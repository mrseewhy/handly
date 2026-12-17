import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { getRootDomain, parseHost, rootOrigin } from "@/lib/tenant-host";

/**
 * Host routing and route protection (Next 16 `proxy.ts`; `middleware.ts` is
 * deprecated). See docs/multi-tenancy.md §4.1.
 *
 *   handly.com/...        served as is (marketing, workspace finder)
 *   www.handly.com/...    redirected to handly.com
 *   acme.handly.com/x     rewritten to /t/acme/x; the browser URL is unchanged
 *   anything else         404
 *
 * The proxy does not touch the database: whether "acme" exists, or is
 * suspended, is decided by the tenant layout and the DAL (`requireTenant()`).
 *
 * The session check here is only a cheap gate that avoids rendering
 * dashboards for anonymous visitors. Real authorization happens again in the
 * DAL, because a cookie can be forged and roles can change mid-session.
 */

/** Internal segment that tenant routes live under; never reachable directly. */
const TENANT_SEGMENT = "/t";

const PROTECTED_PREFIXES = ["/dashboard", "/admin"];
const AUTH_PAGES = ["/sign-in", "/sign-up", "/forgot-password"];

function startsWithSegment(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function notFound(): NextResponse {
  return new NextResponse("Not found", { status: 404 });
}

export function proxy(request: NextRequest) {
  const rootDomain = getRootDomain();
  const host = parseHost(request.headers.get("host"), rootDomain);
  const { pathname, search } = request.nextUrl;

  switch (host.kind) {
    case "invalid":
      return notFound();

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
      return NextResponse.next();

    case "tenant": {
      const sessionCookie = getSessionCookie(request);

      if (!sessionCookie && PROTECTED_PREFIXES.some((p) => startsWithSegment(pathname, p))) {
        const url = request.nextUrl.clone();
        url.pathname = "/sign-in";
        url.search = "";
        url.searchParams.set("next", pathname);
        return NextResponse.redirect(url);
      }

      // Signed-in users do not need the auth pages.
      if (sessionCookie && AUTH_PAGES.includes(pathname)) {
        const url = request.nextUrl.clone();
        url.pathname = "/dashboard";
        url.search = "";
        return NextResponse.redirect(url);
      }

      // `acme.handly.com/t/globex/x` becomes `/t/acme/t/globex/x`, which
      // matches no route: the tenant in the path always comes from the host.
      const url = request.nextUrl.clone();
      url.pathname = `${TENANT_SEGMENT}/${host.slug}${pathname === "/" ? "" : pathname}`;
      return NextResponse.rewrite(url);
    }
  }
}

export const config = {
  matcher: [
    // Skip API routes (they resolve the host themselves), all Next internals
    // (static files, images, and the dev HMR socket, which a tenant rewrite
    // would break) and static assets.
    "/((?!api/|_next/|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)",
  ],
};
