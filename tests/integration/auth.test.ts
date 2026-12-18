/**
 * Per-workspace accounts, end to end through real Better Auth.
 *
 * Builds one Better Auth instance per test workspace the same way
 * lib/auth/index.ts does (a Drizzle adapter wrapped by
 * scopeAdapterToWorkspace) and checks that sign-up, sign-in, sessions and
 * password reset never cross workspaces. docs/multi-tenancy.md §5.1.
 *
 * lib/auth/index.ts itself is server-only, so the instance is rebuilt here;
 * the wrapper under test is the real one.
 *
 * Everything runs in one transaction on one connection, rolled back at the
 * end. The adapter's own transactions are turned off so they cannot commit it.
 *
 * Run with: npm run test:db
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/node-postgres";

import * as schema from "../../lib/db/schema.ts";
import { scopeAdapterToWorkspace } from "../../lib/auth/scoped-adapter.ts";
import { handoff } from "../../lib/auth/handoff-plugin.ts";
import { handoffIdentifier, newHandoffToken } from "../../lib/auth/handoff-token.ts";
import { sslFor } from "../../lib/db/ssl.ts";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  describe("auth integration", () => {
    it("skipped: DATABASE_URL is not set", () => {
      assert.ok(true);
    });
  });
} else {
  const client = new pg.Client({ connectionString, ssl: sslFor(connectionString) });
  const db = drizzle(client, { schema });

  const run = randomUUID().slice(0, 8);
  const orgA = `test_auth_a_${run}`;
  const orgB = `test_auth_b_${run}`;
  const email = `jane-${run}@example.com`;
  const passwordA = "password-for-workspace-a";
  const passwordB = "password-for-workspace-b";

  /** Reset links "sent" by each instance, keyed by workspace. */
  const resetLinks: Record<string, string[]> = { [orgA]: [], [orgB]: [], platform: [] };

  /** A workspace instance, or the platform instance (null: accounts with no workspace). */
  function authFor(organizationId: string | null) {
    return betterAuth({
      secret: "integration-test-secret-integration-test",
      baseURL: "http://localhost:3000",
      database: (options: BetterAuthOptions) =>
        scopeAdapterToWorkspace(
          drizzleAdapter(db, {
            provider: "pg",
            schema: {
              user: schema.user,
              session: schema.session,
              account: schema.account,
              verification: schema.verification,
            },
            schemaName: "auth",
            usePlural: false,
            transaction: false,
          })(options),
          organizationId,
        ),
      emailAndPassword: {
        enabled: true,
        minPasswordLength: 12,
        disableSignUp: organizationId === null,
        sendResetPassword: async ({ url }) => {
          resetLinks[organizationId ?? "platform"].push(url);
        },
      },
      user: {
        additionalFields: {
          role: { type: "string", required: false, defaultValue: "customer", input: false },
          organizationId: { type: "string", required: false, input: false },
        },
      },
      // As in lib/auth/index.ts: only workspace instances hand people over.
      plugins: organizationId === null ? [] : [handoff()],
    });
  }

  const authA = authFor(orgA);
  const authB = authFor(orgB);
  const authPlatform = authFor(null);

  /** The session cookie from a sign-in, ready to send back as a Cookie header. */
  async function signInCookie(auth: ReturnType<typeof authFor>, password: string): Promise<string> {
    const { headers } = await auth.api.signInEmail({
      body: { email, password },
      returnHeaders: true,
    });
    const cookie = headers.get("set-cookie") ?? "";
    const match = cookie.match(/(better-auth\.session_token=[^;]+)/);
    assert.ok(match, "sign-in should set a session cookie");
    return match[1];
  }

  before(async () => {
    await client.connect();
    await client.query("BEGIN");
    for (const id of [orgA, orgB]) {
      await client.query(`INSERT INTO organizations (id, slug, name) VALUES ($1,$2,$3)`, [
        id,
        id.replace(/_/g, "-"),
        `Test ${id}`,
      ]);
    }
  });

  after(async () => {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  });

  describe("per-workspace accounts", () => {
    it("lets one email sign up separately in two workspaces", async () => {
      const a = await authA.api.signUpEmail({ body: { name: "Jane A", email, password: passwordA } });
      const b = await authB.api.signUpEmail({ body: { name: "Jane B", email, password: passwordB } });

      assert.notEqual(a.user.id, b.user.id);
      const rows = await client.query(
        `select id, organization_id from auth."user" where email = $1 order by organization_id`,
        [email],
      );
      assert.deepEqual(
        rows.rows.map((r) => r.organization_id),
        [orgA, orgB],
      );
    });

    it("refuses a second sign-up with the same email in one workspace", async () => {
      await assert.rejects(
        authA.api.signUpEmail({ body: { name: "Jane again", email, password: passwordA } }),
      );
    });

    it("signs in with each workspace's own password only", async () => {
      await signInCookie(authA, passwordA);
      await signInCookie(authB, passwordB);

      await assert.rejects(
        authB.api.signInEmail({ body: { email, password: passwordA } }),
        "workspace A's password must not open workspace B's account",
      );
    });

    it("does not accept one workspace's session in another", async () => {
      const cookieA = await signInCookie(authA, passwordA);
      const headers = new Headers({ cookie: cookieA });

      const inA = await authA.api.getSession({ headers });
      assert.equal((inA?.user as { organizationId?: string } | undefined)?.organizationId, orgA);

      // Same secret, valid signature: only the workspace scope stops it.
      const inB = await authB.api.getSession({ headers });
      assert.equal(inB, null);
    });

    it("sends a reset link only for an account in the workspace asked", async () => {
      const onlyInA = `only-a-${run}@example.com`;
      await authA.api.signUpEmail({ body: { name: "Only A", email: onlyInA, password: passwordA } });

      await authB.api.requestPasswordReset({ body: { email: onlyInA, redirectTo: "/reset-password" } });
      assert.equal(resetLinks[orgB].length, 0, "workspace B has no such account");

      await authA.api.requestPasswordReset({ body: { email: onlyInA, redirectTo: "/reset-password" } });
      assert.equal(resetLinks[orgA].length, 1);
    });

    it("cannot use a reset token from one workspace in another", async () => {
      const url = resetLinks[orgA].at(-1);
      assert.ok(url, "previous test should have produced a link");
      const token = new URL(url).pathname.split("/").pop()!;

      // Better Auth loads the user (scoped) before touching the password, so
      // B fails with "user not found" rather than resetting A's account.
      await assert.rejects(
        authB.api.resetPassword({ body: { token, newPassword: "a-brand-new-password" } }),
        (error: { body?: { code?: string } }) => {
          assert.equal(error.body?.code, "USER_NOT_FOUND");
          return true;
        },
      );
    });
  });

  describe("handoff into a workspace", () => {
    /** Stores a handoff token for `userId`, like issueHandoffToken does. */
    async function mintToken(userId: string, expiresInMs = 60_000): Promise<string> {
      const token = newHandoffToken();
      await client.query(
        `INSERT INTO auth.verification (id, identifier, value, expires_at) VALUES ($1,$2,$3,$4)`,
        [randomUUID(), handoffIdentifier(token), userId, new Date(Date.now() + expiresInMs)],
      );
      return token;
    }

    async function userIdIn(org: string): Promise<string> {
      const row = await client.query(
        `select id from auth."user" where organization_id = $1 and email = $2`,
        [org, email],
      );
      assert.equal(row.rowCount, 1);
      return row.rows[0].id;
    }

    async function visit(auth: ReturnType<typeof authFor>, token: string) {
      const response = await auth.handler(
        new Request(`http://localhost:3000/api/auth/handoff?token=${encodeURIComponent(token)}`),
      );
      return {
        status: response.status,
        location: response.headers.get("location"),
        signedIn: /better-auth\.session_token=[^;]+\./.test(response.headers.get("set-cookie") ?? ""),
      };
    }

    it("signs the user in once and sends them to their area", async () => {
      const token = await mintToken(await userIdIn(orgA));

      const first = await visit(authA, token);
      assert.equal(first.status, 302);
      assert.equal(first.location, "/dashboard");
      assert.equal(first.signedIn, true);

      // Single use: the second visit is refused.
      const second = await visit(authA, token);
      assert.equal(second.location, "/sign-in?handoff=expired");
      assert.equal(second.signedIn, false);
    });

    it("refuses an expired token", async () => {
      const token = await mintToken(await userIdIn(orgA), -1_000);
      const result = await visit(authA, token);
      assert.equal(result.location, "/sign-in?handoff=expired");
      assert.equal(result.signedIn, false);
    });

    it("is not served on the root domain, and a request there does not spend the token", async () => {
      const token = await mintToken(await userIdIn(orgA));

      const onRoot = await authPlatform.handler(
        new Request(`http://localhost:3000/api/auth/handoff?token=${encodeURIComponent(token)}`),
      );
      assert.equal(onRoot.status, 404);

      // Still valid for the workspace it was minted for.
      const result = await visit(authA, token);
      assert.equal(result.signedIn, true);
    });

    it("refuses a token for another workspace's user", async () => {
      const token = await mintToken(await userIdIn(orgA));
      const result = await visit(authB, token);
      assert.equal(result.location, "/sign-in?handoff=expired");
      assert.equal(result.signedIn, false);
    });
  });

  describe("platform staff and workspaces are separate", () => {
    const staffEmail = `staff-${run}@example.com`;
    const staffPassword = "platform-staff-password";

    before(async () => {
      // Platform staff are created by script, not sign-up: insert directly.
      const { hashPassword } = await import("better-auth/crypto");
      const id = randomUUID();
      await client.query(
        `INSERT INTO auth."user" (id, organization_id, name, email, role) VALUES ($1, NULL, 'Staff', $2, 'platform_admin')`,
        [id, staffEmail],
      );
      await client.query(
        `INSERT INTO auth.account (id, account_id, provider_id, user_id, password) VALUES ($1,$2,'credential',$2,$3)`,
        [randomUUID(), id, await hashPassword(staffPassword)],
      );
    });

    it("lets platform staff sign in on the platform instance only", async () => {
      const { user } = await authPlatform.api.signInEmail({ body: { email: staffEmail, password: staffPassword } });
      assert.equal((user as { organizationId?: string | null }).organizationId ?? null, null);

      await assert.rejects(authA.api.signInEmail({ body: { email: staffEmail, password: staffPassword } }));
    });

    it("never lets a workspace account in on the platform instance", async () => {
      await assert.rejects(authPlatform.api.signInEmail({ body: { email, password: passwordA } }));
    });

    it("has no sign-up on the platform instance", async () => {
      await assert.rejects(
        authPlatform.api.signUpEmail({
          body: { name: "Intruder", email: `intruder-${run}@example.com`, password: "intruder-password-1" },
        }),
      );
      const row = await client.query(`select 1 from auth."user" where email = $1`, [`intruder-${run}@example.com`]);
      assert.equal(row.rowCount, 0);
    });
  });
}
