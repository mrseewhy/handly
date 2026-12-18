import { authForHost } from "@/lib/auth";

/**
 * Better Auth's HTTP endpoints, served by the instance for the workspace in
 * the request's host. API routes skip proxy.ts, so the host is resolved here;
 * the root domain, unknown hosts and suspended workspaces get a 404.
 */
async function handle(request: Request): Promise<Response> {
  const auth = await authForHost(request.headers.get("host"));
  if (!auth) return new Response("Not found", { status: 404 });
  return auth.handler(request);
}

export { handle as GET, handle as POST };
