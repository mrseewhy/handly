import "server-only";

import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { getRootDomain, hostnameOf, parseHost, protocolFor } from "@/lib/tenant-host";
import { activeDomainForSlug, slugForCustomHost } from "@/lib/domains/lookup";
import { hostWithRootPort } from "@/lib/domains/rules";
import { scopeAdapterToWorkspace, type WorkspaceScope } from "@/lib/auth/scoped-adapter";
import { handoff } from "@/lib/auth/handoff-plugin";
import { sendEmail } from "@/lib/email/send";
import { passwordResetEmail, verificationEmail } from "@/lib/email/templates";
import { isStaff, normaliseRole } from "@/lib/roles";

/**
 * Better Auth, one instance per workspace (docs/multi-tenancy.md §5).
 *
 * - Each instance's database adapter only sees its workspace's users (see
 *   scoped-adapter.ts), so the same email can hold separate accounts in two
 *   workspaces, and sign-in, sign-up and password reset never cross over.
 * - Credentials (email + password) sign-in; workspace accounts confirm their
 *   email before opening tickets. Only email links are served over HTTP
 *   (lib/auth/http-allowlist.ts); everything else goes through server actions.
 * - URLs are built from the request host and cookies stay host-only, so
 *   reset links and sessions belong to the subdomain they came from.
 * - Suspension is ours, not a plugin's: a suspended account cannot start a
 *   session (hook below), and suspending it deletes its sessions.
 * - `nextCookies()` must be last so it can write cookies from server actions.
 */

const authSchema = {
  user: schema.user,
  session: schema.session,
  account: schema.account,
  verification: schema.verification,
};

function requireSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    // Fail loudly rather than silently signing sessions with an empty secret.
    // Thrown on first use, not on import: `next build` imports every route and
    // must not fail when secrets live only in the deployment environment.
    throw new Error(
      "BETTER_AUTH_SECRET is not set. Generate one with: openssl rand -base64 32",
    );
  }
  return secret;
}

/**
 * One instance per workspace (organizationId = the workspace) plus one for
 * platform staff on the root domain (organizationId = null: accounts that
 * belong to no workspace). The scoped adapter keeps each to its own accounts.
 */
/** A workspace's display name, for the emails its instance sends. */
async function workspaceName(organizationId: string | null): Promise<string> {
  if (!organizationId) return "Handly";
  const [org] = await db
    .select({ name: schema.organizations.name })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, organizationId))
    .limit(1);
  return org?.name ?? "Handly";
}

const createAuth = (organizationId: WorkspaceScope, hosts: string[]) =>
  betterAuth({
    appName: "Handly",
    secret: requireSecret(),

    /**
     * Built from the request's own host, so a reset link requested on
     * acme.handly.com points back to acme.handly.com. Each instance accepts
     * only its own hosts (the workspace's subdomain and active custom domain,
     * or the root domain for platform staff); any other host makes Better
     * Auth throw instead of building links to it. Cookies stay host-only (no
     * crossSubDomainCookies), so a session never crosses workspaces.
     */
    baseURL: {
      allowedHosts: hosts,
      protocol: protocolFor(getRootDomain()),
    },

    database: (options: BetterAuthOptions) =>
      scopeAdapterToWorkspace(
        drizzleAdapter(db, {
          provider: "pg",
          schema: authSchema,
          schemaName: "auth",
          usePlural: false,
        })(options),
        organizationId,
      ),

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      requireEmailVerification: false,
      // Platform staff are created only by `npm run platform:create-admin`:
      // nobody signs up on the root domain's auth endpoint.
      disableSignUp: organizationId === null,

      // Sent through lib/email (the local outbox in development).
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          tag: "password-reset",
          ...passwordResetEmail({ workspace: await workspaceName(organizationId), name: user.name, link: url }),
        });
      },
    },

    /**
     * Email confirmation for workspace accounts (docs/multi-tenancy.md §5.5).
     * Sent when a customer signs up, and on request from the "confirm your
     * email" banner. A confirmed address is required to open tickets, not to
     * sign in. The link is built for the host the request came in on, so it
     * opens the right workspace.
     */
    emailVerification:
      organizationId === null
        ? undefined
        : {
            sendOnSignUp: true,
            autoSignInAfterVerification: true,
            expiresIn: 24 * 60 * 60,
            sendVerificationEmail: async ({ user, url }) => {
              await sendEmail({
                to: user.email,
                tag: "verify-email",
                ...verificationEmail({
                  workspace: await workspaceName(organizationId),
                  name: user.name,
                  link: url,
                  // Owners confirm too (sent at sign-up); their email isn't about opening tickets.
                  // A missing role reads as customer (normaliseRole), so customers never get staff wording.
                  staff: isStaff(normaliseRole((user as { role?: string | null }).role)),
                }),
              });
            },
          },

    user: {
      // Account self-deletion, only through deleteOwnAccount (the HTTP
      // endpoint is closed, see lib/auth/http-allowlist.ts), which also
      // refuses accounts with open tickets. The owner rule is repeated here
      // so no path can leave a workspace without an owner.
      deleteUser: {
        enabled: true,
        beforeDelete: async (deleted) => {
          if ((deleted as { role?: string | null }).role === "owner") {
            throw new APIError("FORBIDDEN", {
              message: "Transfer ownership of the workspace before deleting this account.",
            });
          }
        },
      },
      additionalFields: {
        // Never accepted from the client: sign-up and update-user must not let
        // anyone choose "admin". Admins are made only by promoteToAdmin().
        role: {
          type: "string",
          required: false,
          defaultValue: "customer",
          input: false,
        },
        // Always this instance's workspace: the scoped adapter sets it on
        // create and filters on it everywhere else.
        organizationId: {
          type: "string",
          required: false,
          input: false,
        },
      },
    },

    databaseHooks: {
      session: {
        create: {
          // A suspended account cannot start a session. Sessions it already
          // had are deleted when it is suspended (setUserSuspended).
          before: async (session) => {
            const [owner] = await db
              .select({ suspendedAt: schema.user.suspendedAt })
              .from(schema.user)
              .where(
                and(
                  eq(schema.user.id, session.userId),
                  organizationId === null
                    ? isNull(schema.user.organizationId)
                    : eq(schema.user.organizationId, organizationId),
                ),
              )
              .limit(1);
            if (!owner || owner.suspendedAt) {
              throw new APIError("FORBIDDEN", { message: "This account is suspended." });
            }
          },
        },
      },
    },

    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh once a day
    },

    // handoff: signs someone in on this host from a single-use token (sign-up
    // on the root domain, accepted invitations). Workspace instances only: the
    // platform instance never hands anyone over, so a request reaching it on
    // the root host cannot consume a workspace's token. nextCookies stays last.
    plugins: organizationId === null ? [nextCookies()] : [handoff(), nextCookies()],
  });

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth["$Infer"]["Session"];

/**
 * Instances are built on first use per workspace and kept, so a request does
 * not pay for `betterAuth()` each time. Bounded: past the limit the oldest
 * entry is dropped (Map keeps insertion order).
 */
const MAX_INSTANCES = 500;
const instances = new Map<string, { auth: Auth; domain: string | null }>();

export interface WorkspaceRef {
  id: string;
  slug: string;
}

/**
 * Better Auth for a workspace. Its allowed hosts are the workspace's
 * subdomain and, when it has one, its active custom domain; the instance is
 * rebuilt when the custom domain changes (looked up through the short-lived
 * domain cache).
 */
export async function getAuthFor(workspace: WorkspaceRef): Promise<Auth> {
  const root = getRootDomain();
  const domain = await activeDomainForSlug(workspace.slug);
  const cachedEntry = instances.get(workspace.id);
  if (cachedEntry && cachedEntry.domain === domain) return cachedEntry.auth;

  const hosts = [`${workspace.slug}.${root}`];
  if (domain) hosts.push(hostWithRootPort(domain, root));
  const auth = createAuth(workspace.id, hosts);
  instances.set(workspace.id, { auth, domain });
  if (instances.size > MAX_INSTANCES) {
    const oldest = instances.keys().next().value;
    if (oldest !== undefined) instances.delete(oldest);
  }
  return auth;
}

/** Cache key for the platform instance (no workspace). */
const PLATFORM_KEY = "\u0000platform";

/** Better Auth for platform staff: root domain only, accounts with no workspace. */
export function getPlatformAuth(): Auth {
  let entry = instances.get(PLATFORM_KEY);
  if (!entry) {
    entry = { auth: createAuth(null, [getRootDomain()]), domain: null };
    instances.set(PLATFORM_KEY, entry);
  }
  return entry.auth;
}

/** Drops a workspace's cached instance (deleted workspace, changed domain). */
export function forgetAuthFor(organizationId: string): void {
  instances.delete(organizationId);
}

/**
 * The auth instance for a request's host: the platform instance on the root
 * domain, the workspace's instance on an active workspace's subdomain, and
 * null for unknown hosts and suspended workspaces. Used by the /api/auth
 * route handler, which runs outside the proxy and resolves the host itself.
 */
export async function authForHost(host: string | null): Promise<Auth | null> {
  const parsed = parseHost(host, getRootDomain());
  if (parsed.kind === "root") return getPlatformAuth();
  const slug =
    parsed.kind === "tenant"
      ? parsed.slug
      : parsed.kind === "invalid" && host
        ? await slugForCustomHost(hostnameOf(host))
        : null;
  if (!slug) return null;

  const [org] = await db
    .select({ id: schema.organizations.id })
    .from(schema.organizations)
    .where(
      and(
        eq(schema.organizations.slug, slug),
        eq(schema.organizations.status, "active"),
      ),
    )
    .limit(1);

  return org ? getAuthFor({ id: org.id, slug }) : null;
}
