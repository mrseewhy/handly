import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { domains, type DomainRow } from "../db/schema.ts";
import type * as schema from "../db/schema.ts";

/**
 * Custom domain storage (docs/multi-tenancy.md §14). Takes the database as a
 * parameter so the database tests can run it inside their rolled-back
 * transaction; the app calls it from lib/data/actions/domains.ts.
 */

type Database = NodePgDatabase<typeof schema>;

const UNIQUE_VIOLATION = "23505";

export async function getDomainForOrganization(db: Database, organizationId: string): Promise<DomainRow | null> {
  const [row] = await db.select().from(domains).where(eq(domains.organizationId, organizationId)).limit(1);
  return row ?? null;
}

export type AddDomainResult =
  | { ok: true; domain: DomainRow }
  | { ok: false; error: string };

/**
 * Adds a pending custom domain for a workspace. One per workspace, and a
 * hostname can belong to only one workspace: the unique indexes decide, so
 * two workspaces racing for the same hostname cannot both get it.
 */
export async function addDomain(db: Database, organizationId: string, hostname: string): Promise<AddDomainResult> {
  if (await getDomainForOrganization(db, organizationId)) {
    return { ok: false, error: "Remove the current custom domain before adding another." };
  }
  try {
    const [domain] = await db
      .insert(domains)
      .values({ id: randomUUID(), organizationId, hostname, status: "pending" })
      .returning();
    return { ok: true, domain };
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code
      ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === UNIQUE_VIOLATION) return { ok: false, error: "That hostname is already in use by another workspace." };
    throw error;
  }
}

/**
 * Records a DNS check. A passing check activates the domain; a failing one
 * puts it back to pending, which also stops the subdomain redirecting to it,
 * so a workspace whose DNS breaks falls back to its subdomain.
 */
export async function recordDomainCheck(
  db: Database,
  domainId: string,
  result: { ok: true } | { ok: false; error: string },
): Promise<DomainRow | null> {
  const now = new Date();
  const [row] = await db
    .update(domains)
    .set(
      result.ok
        ? { status: "active", verifiedAt: now, lastCheckedAt: now, lastError: null }
        : { status: "pending", lastCheckedAt: now, lastError: result.error },
    )
    .where(eq(domains.id, domainId))
    .returning();
  return row ?? null;
}

/** Removes a workspace's custom domain; returns the removed hostname, if any. */
export async function removeDomain(db: Database, organizationId: string): Promise<string | null> {
  const [row] = await db
    .delete(domains)
    .where(eq(domains.organizationId, organizationId))
    .returning({ hostname: domains.hostname });
  return row?.hostname ?? null;
}
