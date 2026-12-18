import { timingSafeEqual } from "node:crypto";
import { resolveCname } from "node:dns/promises";
import { forgetAuthFor } from "@/lib/auth";
import { db } from "@/lib/db";
import { clearDomainCache } from "@/lib/domains/lookup";
import { cnameTarget } from "@/lib/domains/rules";
import { runMaintenance } from "@/lib/maintenance";
import { getRootDomain } from "@/lib/tenant-host";

/**
 * GET /api/cron/maintenance — the daily maintenance job (lib/maintenance.ts),
 * scheduled in vercel.json.
 *
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Without a
 * CRON_SECRET the route does not exist (404), and a wrong or missing token
 * gets 401, so nobody else can trigger DNS lookups or deletions.
 */
export const maxDuration = 60;

function authorized(request: Request): boolean | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return null;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  const auth = authorized(request);
  if (auth === null) return new Response("Not found", { status: 404 });
  if (!auth) return new Response("Unauthorized", { status: 401 });

  const report = await runMaintenance(db, { cnameTarget: cnameTarget(getRootDomain()), resolveCname });

  // A domain changed state: forget cached routing and auth hosts in this
  // instance (other instances refresh within the cache lifetime).
  if (report.changedOrganizationIds.length) {
    clearDomainCache();
    for (const organizationId of report.changedOrganizationIds) forgetAuthFor(organizationId);
  }

  console.info("[maintenance]", JSON.stringify(report));
  return Response.json(report, { headers: { "Cache-Control": "no-store" } });
}
