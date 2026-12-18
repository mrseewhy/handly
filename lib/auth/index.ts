import "server-only";

import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { getRootDomain, parseHost, protocolFor } from "@/lib/tenant-host";
import { scopeAdapterToWorkspace } from "@/lib/auth/scoped-adapter";
import { handoff } from "@/lib/auth/handoff-plugin";

/**
 * Better Auth, one instance per workspace (docs/multi-tenancy.md §5).
 *
 * - Each instance's database adapter only sees its workspace's users (see
 *   scoped-adapter.ts), so the same email can hold separate accounts in two
 *   workspaces, and sign-in, sign-up and password reset never cross over.
 * - Credentials (email + password) sign-in, no email verification yet.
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

const createAuth = (organizationId: string) =>
  betterAuth({
    appName: "Handly",
    secret: requireSecret(),

    /**
     * Built from the request's own host, so a reset link requested on
     * acme.handly.com points back to acme.handly.com. Only the root domain
     * and its direct subdomains are accepted; any other host makes Better
     * Auth throw instead of building links to it. Cookies stay host-only (no
     * crossSubDomainCookies), so a session never crosses workspaces.
     */
    baseURL: {
      allowedHosts: [getRootDomain(), `*.${getRootDomain()}`],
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

      /**
       * No email provider is configured yet. Better Auth refuses to start a
       * reset without this callback, so we implement it by logging the link
       * instead of silently dropping it: an admin can copy the URL from the
       * server logs and pass it on. Swap this body for a real send when a
       * provider is added.
       */
      sendResetPassword: async ({ user, url }) => {
        console.info(`[auth] password reset for ${user.email}: ${url}`);
      },
    },

    user: {
      // Account self-deletion. Off by default in Better Auth; our DAL guards
      // it so an account with open tickets cannot be removed.
      deleteUser: { enabled: true },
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
                  eq(schema.user.organizationId, organizationId),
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
    // on the root domain, accepted invitations). nextCookies must stay last.
    plugins: [handoff(), nextCookies()],
  });

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth["$Infer"]["Session"];

/**
 * Instances are built on first use per workspace and kept, so a request does
 * not pay for `betterAuth()` each time. Bounded: past the limit the oldest
 * entry is dropped (Map keeps insertion order).
 */
const MAX_INSTANCES = 500;
const instances = new Map<string, Auth>();

export function getAuthFor(organizationId: string): Auth {
  let instance = instances.get(organizationId);
  if (!instance) {
    instance = createAuth(organizationId);
    instances.set(organizationId, instance);
    if (instances.size > MAX_INSTANCES) {
      const oldest = instances.keys().next().value;
      if (oldest !== undefined) instances.delete(oldest);
    }
  }
  return instance;
}

/**
 * The auth instance for an active workspace's host, or null for the root
 * domain, unknown hosts and suspended workspaces. Used by the /api/auth route
 * handler, which runs outside the proxy and resolves the host itself.
 */
export async function authForHost(host: string | null): Promise<Auth | null> {
  const parsed = parseHost(host, getRootDomain());
  if (parsed.kind !== "tenant") return null;

  const [org] = await db
    .select({ id: schema.organizations.id })
    .from(schema.organizations)
    .where(
      and(
        eq(schema.organizations.slug, parsed.slug),
        eq(schema.organizations.status, "active"),
      ),
    )
    .limit(1);

  return org ? getAuthFor(org.id) : null;
}
