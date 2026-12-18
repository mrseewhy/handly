"use server";

import { randomUUID } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { organizations, platformAuditLog } from "@/lib/db/schema";
import { createPasswordAccount, issueHandoffToken } from "@/lib/data/accounts";
import { handoffUrl } from "@/lib/auth/handoff-token";
import { getAuthFor } from "@/lib/auth";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { BOT_CHECK_FAILED, passesBotCheck } from "@/lib/turnstile/server";
import { validateRegistration, type RegistrationField } from "@/lib/registration";
import { getRootDomain, parseHost, tenantOrigin, validateSubdomain } from "@/lib/tenant-host";

/**
 * Organisation sign-up on the root domain (docs/multi-tenancy.md §5.4).
 *
 * One transaction creates the organisation, its owner account and an audit
 * entry; then the browser is handed off to the new subdomain, signed in.
 */

export interface RegisterState {
  error: string | null;
  fieldErrors: Partial<Record<RegistrationField, string>>;
  /** Echoed back so the form keeps what was typed (never the password). */
  values: Partial<Record<RegistrationField, string>>;
  /**
   * The handoff link into the new workspace, for the browser to open. Returned
   * rather than redirect()ed so only the browser itself ever requests the
   * single-use link (see AcceptState in lib/data/actions/invitations.ts).
   */
  redirectTo?: string;
}

/** A deleted workspace's subdomain stays unavailable for this long. */
const DELETED_SLUG_HOLD_MS = 30 * 24 * 60 * 60_000;

const UNIQUE_VIOLATION = "23505";

/** True when nobody has, or recently had, this subdomain. */
async function isSlugFree(slug: string): Promise<boolean> {
  const [taken] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (taken) return false;

  // Freshly deleted workspaces keep their subdomain for a while, so nobody can
  // pick it up and receive mail or links meant for the old organisation.
  const [recentlyDeleted] = await db
    .select({ id: platformAuditLog.id })
    .from(platformAuditLog)
    .where(
      and(
        eq(platformAuditLog.action, "org_deleted"),
        eq(platformAuditLog.organizationSlug, slug),
        gt(platformAuditLog.createdAt, new Date(Date.now() - DELETED_SLUG_HOLD_MS)),
      ),
    )
    .limit(1);
  return !recentlyDeleted;
}

/** For the form's live check: is this subdomain valid and free? */
export async function checkSubdomain(
  input: string,
): Promise<{ ok: true; slug: string } | { ok: false; reason: string }> {
  const check = validateSubdomain(input);
  if (!check.ok) return check;

  const limit = await rateLimit(await clientKey("check-subdomain"), { limit: 60, windowMs: 5 * 60_000 });
  if (!limit.ok) return { ok: false, reason: "Too many checks. Wait a moment and try again." };

  return (await isSlugFree(check.slug))
    ? check
    : { ok: false, reason: "That subdomain is taken." };
}

export async function registerOrganization(
  _prev: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  const read = (key: RegistrationField) => String(formData.get(key) ?? "");
  const values = {
    organizationName: read("organizationName"),
    subdomain: read("subdomain"),
    name: read("name"),
    email: read("email"),
  };
  const fail = (error: string | null, fieldErrors: RegisterState["fieldErrors"] = {}) => ({
    error,
    fieldErrors,
    values,
  });

  // Organisations are created on the root domain only.
  const host = parseHost((await headers()).get("host"), getRootDomain());
  if (host.kind !== "root") return fail("Create your workspace from the main Handly site.");

  const check = validateRegistration({ ...values, password: read("password") });
  if (!check.ok) return fail("Please fix the highlighted fields.", check.fieldErrors);
  const input = check.value;

  // Each sign-up creates a workspace: keep it to a handful per network per hour.
  const limit = await rateLimit(await clientKey("register"), { limit: 5, windowMs: 60 * 60_000 });
  if (!limit.ok) return fail("Too many sign-ups from your network. Try again later.");

  // Bots are stopped before anything is created. The widget puts its token in
  // the form as cf-turnstile-response.
  if (!(await passesBotCheck(formData.get("cf-turnstile-response"), "register"))) {
    return fail(BOT_CHECK_FAILED);
  }

  if (!(await isSlugFree(input.slug))) {
    return fail("Please fix the highlighted fields.", { subdomain: "That subdomain is taken." });
  }

  const organizationId = `org_${randomUUID()}`;
  let token: string;
  try {
    token = await db.transaction(async (tx) => {
      await tx.insert(organizations).values({
        id: organizationId,
        slug: input.slug,
        name: input.organizationName,
      });

      const ownerId = await createPasswordAccount(tx, {
        organizationId,
        name: input.name,
        email: input.email,
        password: input.password,
        role: "owner",
      });

      await tx.insert(platformAuditLog).values({
        id: randomUUID(),
        actorId: ownerId,
        action: "org_created",
        organizationId,
        organizationSlug: input.slug,
        detail: { name: input.organizationName },
      });

      return issueHandoffToken(tx, ownerId);
    });
  } catch (error) {
    // Two sign-ups raced for the same subdomain: the unique index decides.
    // Drizzle wraps the driver error, so the code may be on `cause`.
    const pgCode = (error as { code?: string; cause?: { code?: string } }).code
      ?? (error as { cause?: { code?: string } }).cause?.code;
    if (pgCode === UNIQUE_VIOLATION) {
      return fail("Please fix the highlighted fields.", { subdomain: "That subdomain is taken." });
    }
    console.error("[register] could not create organisation", error);
    return fail("We could not create your workspace. Try again in a moment.");
  }

  const origin = tenantOrigin(input.slug, getRootDomain());
  await sendOwnerConfirmation(organizationId, input.slug, input.email, origin);

  return { error: null, fieldErrors: {}, values, redirectTo: handoffUrl(origin, token) };
}

/**
 * Emails the new owner a link to confirm their address, as customer sign-up
 * does. Sent through the new workspace's own auth instance with its host, so
 * the link opens on the workspace (Better Auth builds links from the request
 * host and accepts only the workspace's own). Best effort: a failure never
 * blocks sign-up, and the banner in the workspace can send a new link.
 */
async function sendOwnerConfirmation(organizationId: string, slug: string, email: string, origin: string) {
  try {
    const auth = await getAuthFor({ id: organizationId, slug });
    await auth.api.sendVerificationEmail({
      body: { email, callbackURL: "/admin?verified=1" },
      headers: new Headers({ host: new URL(origin).host }),
    });
  } catch (error) {
    console.error("[register] could not send the owner's confirmation email", error);
  }
}
