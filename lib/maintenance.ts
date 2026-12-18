import { and, asc, isNull, lt, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { domains, invitations, verification } from "./db/schema.ts";
import type * as schema from "./db/schema.ts";
import { deleteExpiredRateLimits } from "./rate-limit-store.ts";
import { verifyDomainDns, type CnameResolver } from "./domains/rules.ts";
import { recordDomainCheck } from "./domains/store.ts";

/**
 * The daily maintenance job (app/api/cron/maintenance, run by Vercel Cron).
 *
 * - Re-checks every custom domain's DNS: an active domain whose CNAME has
 *   gone back to pending, which stops the subdomain redirecting to it (so a
 *   workspace is never stranded on a dead address), and a pending one that
 *   now resolves goes live without anyone pressing "Check now".
 * - Deletes expired rate-limit counters, used or expired sign-in tokens and
 *   reset links, and invitations that expired more than 30 days ago.
 *
 * Takes the database and DNS resolver as parameters, so it is tested in a
 * rolled-back transaction with a fake resolver.
 */

type Database = NodePgDatabase<typeof schema>;

export interface MaintenanceReport {
  domainsChecked: number;
  domainsActivated: string[];
  domainsDeactivated: string[];
  /** Workspaces whose custom domain changed state, so caches can be refreshed. */
  changedOrganizationIds: string[];
  rateLimitsDeleted: number;
  verificationsDeleted: number;
  invitationsDeleted: number;
}

/** At most this many domains per run, oldest check first, to stay within the function's time limit. */
const DOMAIN_BATCH = 200;

export async function runMaintenance(
  db: Database,
  options: { cnameTarget: string; resolveCname: CnameResolver; now?: Date },
): Promise<MaintenanceReport> {
  const now = options.now ?? new Date();
  const report: MaintenanceReport = {
    domainsChecked: 0,
    domainsActivated: [],
    domainsDeactivated: [],
    changedOrganizationIds: [],
    rateLimitsDeleted: 0,
    verificationsDeleted: 0,
    invitationsDeleted: 0,
  };

  const toCheck = await db
    .select({ id: domains.id, organizationId: domains.organizationId, hostname: domains.hostname, status: domains.status })
    .from(domains)
    .orderBy(sql`${domains.lastCheckedAt} asc nulls first`, asc(domains.createdAt))
    .limit(DOMAIN_BATCH);

  for (const domain of toCheck) {
    const dns = await verifyDomainDns(domain.hostname, options.cnameTarget, options.resolveCname);
    await recordDomainCheck(db, domain.id, dns);
    report.domainsChecked += 1;
    if (dns.ok !== (domain.status === "active")) {
      (dns.ok ? report.domainsActivated : report.domainsDeactivated).push(domain.hostname);
      report.changedOrganizationIds.push(domain.organizationId);
    }
  }

  report.rateLimitsDeleted = await deleteExpiredRateLimits(db);

  const expiredVerifications = await db
    .delete(verification)
    .where(lt(verification.expiresAt, now))
    .returning({ id: verification.id });
  report.verificationsDeleted = expiredVerifications.length;

  const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60_000);
  const staleInvitations = await db
    .delete(invitations)
    .where(and(isNull(invitations.acceptedAt), lt(invitations.expiresAt, monthAgo)))
    .returning({ id: invitations.id });
  report.invitationsDeleted = staleInvitations.length;

  return report;
}
