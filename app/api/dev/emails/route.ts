import { emailDriver, readOutbox } from "@/lib/email/send";

/**
 * GET /api/dev/emails?to=someone@example.com
 *
 * Emails held by the local "outbox" sender (lib/email/send.ts), newest
 * first, optionally for one recipient. The e2e tests read invitation and
 * verification links from here. Not found in production, or with any other
 * sender.
 */
export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production" || emailDriver() !== "outbox") {
    return new Response("Not found", { status: 404 });
  }
  const to = new URL(request.url).searchParams.get("to")?.toLowerCase();
  const emails = readOutbox().filter((email) => !to || email.to.toLowerCase() === to);
  return Response.json(emails, { headers: { "Cache-Control": "no-store" } });
}
