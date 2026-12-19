import type { NextConfig } from "next";
import { SERVER_ACTION_BODY_LIMIT_BYTES } from "./lib/attachments-config.ts";

/**
 * Security headers on every response: the marketing site, every workspace
 * (subdomain or custom domain), the platform console and the API.
 *
 * - No framing anywhere (frame-ancestors + X-Frame-Options for old browsers),
 *   so nobody can load the admin area or the console in a hidden frame and
 *   trick a click on "Delete" or "Make owner".
 * - HSTS: browsers ignore it over plain http, so local *.localhost
 *   development is unaffected.
 * - The CSP is deliberately limited to directives that need no nonce. A
 *   script-src policy needs per-request nonces, which forces every page to
 *   render dynamically and must allow Turnstile and the inline theme script;
 *   that is a separate change.
 */
const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // Workspaces are served on subdomains (acme.localhost:3000 in development);
  // without this the dev server blocks their requests for dev-only assets.
  allowedDevOrigins: ["*.localhost"],
  // No "X-Powered-By: Next.js": it only tells scanners what to try.
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // Ticket and reply attachments are sent through server actions, whose
      // default 1 MB body limit rejected any file over 1 MB. Derived from the
      // attachment budget so the two cannot drift apart.
      bodySizeLimit: SERVER_ACTION_BODY_LIMIT_BYTES,
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
