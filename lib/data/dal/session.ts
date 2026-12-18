import "server-only";
import { redirect } from "next/navigation";

import { headers } from "next/headers";
import { cache } from "react";
import { getTenant, getWorkspaceAuth } from "@/lib/data/dal/tenant";
import { canManagePeople, isStaff, landingPathFor, normaliseRole, type Role } from "@/lib/roles";

/**
 * Session access for the DAL.
 *
 * This is the ONLY place the app turns a request into an identity. Every
 * exported DAL function calls one of the helpers below, so a page can never
 * read another user's data by forgetting a check.
 *
 * `cache()` dedupes the lookup within a single render pass.
 */

export type { Role } from "@/lib/roles";

export class UnauthorizedError extends Error {
  constructor(message = "You must be signed in to do that.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "You do not have access to this.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export interface Actor {
  id: string;
  /** The workspace this request is for; the actor's account belongs to it. */
  organizationId: string;
  name: string;
  email: string;
  /** owner, admin, agent or customer; anything unknown is treated as customer. */
  role: Role;
  initials: string;
  /** Confirmed by the emailed link; needed to open tickets. */
  emailVerified: boolean;
}

export function initialsFor(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}


/** Returns the signed-in actor, or null when there is no session. */
export const getActor = cache(async (): Promise<Actor | null> => {
  // Nobody is signed in outside an active workspace: on the root domain, on
  // an unknown subdomain, or on a suspended organisation's subdomain.
  const tenant = await getTenant();
  const auth = await getWorkspaceAuth();
  if (!tenant || !auth) return null;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;

  const { user } = session;
  const extra = user as { organizationId?: string | null };
  // The scoped adapter already refuses other workspaces' sessions; checked
  // again here because this is the one place a request becomes an identity.
  if (extra.organizationId !== tenant.id) return null;
  return {
    id: user.id,
    organizationId: tenant.id,
    name: user.name,
    email: user.email,
    role: normaliseRole((user as { role?: string | null }).role),
    initials: initialsFor(user.name),
    emailVerified: Boolean(user.emailVerified),
  };
});

/** Throws unless there is a session. Use in server actions and guarded pages. */
export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new UnauthorizedError();
  return actor;
}

/** Throws unless the signed-in actor is staff (owner, admin or agent). */
export async function requireStaff(): Promise<Actor> {
  const actor = await requireActor();
  if (!isStaff(actor.role)) throw new ForbiddenError();
  return actor;
}

/** Throws unless the signed-in actor may manage customers and the team (owner or admin). */
export async function requirePeopleManager(): Promise<Actor> {
  const actor = await requireActor();
  if (!canManagePeople(actor.role)) throw new ForbiddenError();
  return actor;
}

/**
 * Page-level staff guard.
 *
 * Acts instead of throwing: a staff page reached by a customer should redirect
 * them, not render a 500. Next renders the layout and page in parallel, so the
 * layout's own redirect cannot be relied on to run first — the page's data
 * calls would throw before it happened.
 */
export async function requireStaffPage(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/sign-in?next=/admin");
  if (!isStaff(actor.role)) redirect("/dashboard");
  return actor;
}

/** Page-level guard for people management: agents are sent to the staff dashboard. */
export async function requirePeopleManagerPage(): Promise<Actor> {
  const actor = await requireStaffPage();
  if (!canManagePeople(actor.role)) redirect("/admin");
  return actor;
}

/**
 * Staff can see every ticket in their workspace; customers only their own.
 * Returns the actor plus whether they are staff.
 */
export async function requireTicketReader(): Promise<{ actor: Actor; isStaff: boolean }> {
  const actor = await requireActor();
  return { actor, isStaff: isStaff(actor.role) };
}

/**
 * For the sign-in, sign-up and forgot-password pages: someone already signed
 * in to this workspace goes to their own area instead. Checks the session
 * itself rather than the cookie, so a stale cookie never causes a redirect.
 */
export async function redirectIfSignedIn(): Promise<void> {
  const actor = await getActor();
  if (actor) redirect(landingPathFor(actor.role));
}
