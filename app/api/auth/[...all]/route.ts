import { authForHost } from "@/lib/auth";
import { isPublicAuthRequest } from "@/lib/auth/http-allowlist";

/**
 * Better Auth's HTTP endpoints, served by the instance for the workspace in
 * the request's host. API routes skip proxy.ts, so the host is resolved here;
 * the root domain, unknown hosts and suspended workspaces get a 404.
 *
 * Only the links people open from an email or a redirect are served
 * (lib/auth/http-allowlist.ts). Sign-in, sign-up, resets and account deletion
 * go through server actions, which add the checks Better Auth does not make.
 */
async function handle(request: Request): Promise<Response> {
  if (!isPublicAuthRequest(request.method, new URL(request.url).pathname)) {
    return new Response("Not found", { status: 404 });
  }
  const auth = await authForHost(request.headers.get("host"));
  if (!auth) return new Response("Not found", { status: 404 });
  return auth.handler(request);
}

export { handle as GET, handle as POST };
