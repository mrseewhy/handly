import "server-only";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins";
import { APIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { getRootDomain, parseHost, protocolFor } from "@/lib/tenant-host";

/**
 * Better Auth server instance.
 *
 * - Credentials (email + password) sign-in, no email verification in this app.
 * - The admin plugin provides `role`, ban, and user-management endpoints.
 * - `nextCookies()` must be last so it can write cookies from server actions.
 * - Served on every workspace subdomain; see `baseURL` below.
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
 * The active workspace a sign-up request was made on, from its host.
 *
 * Accounts belong to one workspace (docs/multi-tenancy.md §5.1), so a user
 * row is never created without one. Server actions call `auth.api.*` with
 * the request headers, which is where the host comes from.
 */
async function workspaceIdForSignUp(headers: Headers | undefined): Promise<string> {
  const host = parseHost(headers?.get("host"), getRootDomain());
  if (host.kind !== "tenant") {
    throw new APIError("FORBIDDEN", { message: "Accounts are created on a workspace's own address." });
  }
  const [org] = await db
    .select({ id: schema.organizations.id })
    .from(schema.organizations)
    .where(and(eq(schema.organizations.slug, host.slug), eq(schema.organizations.status, "active")))
    .limit(1);
  if (!org) throw new APIError("FORBIDDEN", { message: "This workspace is not available." });
  return org.id;
}

const createAuth = () =>
  betterAuth({
  appName: "Handly",
  secret: requireSecret(),
  /**
   * Built from the request's own host, so a reset link requested on
   * acme.handly.com points back to acme.handly.com. Only the root domain and
   * its direct subdomains are accepted; any other host makes Better Auth
   * throw instead of building links to it. Cookies stay host-only (no
   * crossSubDomainCookies), so a session never crosses workspaces.
   * See docs/multi-tenancy.md §5.2–5.3.
   */
  baseURL: {
    allowedHosts: [getRootDomain(), `*.${getRootDomain()}`],
    protocol: protocolFor(getRootDomain()),
  },

  database: drizzleAdapter(db, {
    provider: "pg",
    schema: authSchema,
    schemaName: "auth",
    usePlural: false,
  }),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    requireEmailVerification: false,

    /**
     * No email provider is configured yet. Better Auth refuses to start a reset
     * without this callback, so we implement it by logging the link instead of
     * silently dropping it: an admin can copy the URL from the server logs and
     * pass it on. Swap this body for a real send when a provider is added.
     */
    sendResetPassword: async ({ user, url }) => {
      console.info(
        `[auth] password reset for ${user.email}: ${url}`,
      );
    },
  },

  user: {
    // Account self-deletion. Off by default in Better Auth; our DAL guards it
    // so an account with open tickets cannot be removed.
    deleteUser: { enabled: true },
    additionalFields: {
      // Never accepted from the client: sign-up and update-user must not let
      // anyone choose "admin". Admins are made only by promoteToAdmin(). (The
      // admin plugin also declares role with input: false, but this must not
      // rely on that override.)
      role: {
        type: "string",
        required: false,
        defaultValue: "customer",
        input: false,
      },
      // Set from the request host by the create hook below, never by the client.
      organizationId: {
        type: "string",
        required: false,
        input: false,
      },
    },
  },

  databaseHooks: {
    user: {
      create: {
        before: async (data, ctx) => ({
          data: { ...data, organizationId: await workspaceIdForSignUp(ctx?.headers) },
        }),
      },
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh once a day
  },

  plugins: [admin(), nextCookies()],
  });

/**
 * The auth instance is built on first use.
 *
 * Both `betterAuth()` and its secret check used to run at import time, so
 * `next build` failed outright when only the deployment environment had the
 * secret. Deferring keeps the build environment-independent while still failing
 * loudly on the first real request.
 */
let instance: ReturnType<typeof createAuth> | undefined;

function getAuth(): ReturnType<typeof createAuth> {
  instance ??= createAuth();
  return instance;
}

export const auth = new Proxy({} as ReturnType<typeof createAuth>, {
  get(_target, prop) {
    const instance = getAuth();
    const value = Reflect.get(instance, prop) as unknown;
    return typeof value === "function" ? value.bind(instance) : value;
  },
  // Without this, `"handler" in auth` (used by toNextJsHandler) reports false
  // against the empty proxy target and the adapter treats auth as a bare
  // function, which fails at runtime.
  has(_target, prop) {
    return prop in getAuth();
  },
});

export type AuthSession = ReturnType<typeof createAuth>["$Infer"]["Session"];
