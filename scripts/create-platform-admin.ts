/**
 * Creates a platform staff account for the console (handly.com/admin/platform).
 * It belongs to no workspace and can sign in only on the root domain.
 * docs/multi-tenancy.md §10.
 *
 * Use it for the first admin: once one exists, admins invite everyone else
 * from the console's Staff page. --role is admin (the default) or manager.
 *
 *   npm run platform:create-admin -- --email you@example.com --name "Your Name" [--role manager]
 *
 * The password is read from PLATFORM_ADMIN_PASSWORD (at least 12 characters).
 * Without it, a strong one is generated and printed once.
 */
import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";
import { sslFor } from "../lib/db/ssl.ts";

const ROLES = { admin: "platform_admin", manager: "platform_manager" } as const;

function fail(message: string): never {
  console.error(`error: ${message}`);
  console.error('usage: npm run platform:create-admin -- --email you@example.com --name "Your Name" [--role admin|manager]');
  process.exit(1);
}

const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string" } },
});

const email = values.email?.trim().toLowerCase() ?? "";
const name = values.name?.trim() ?? "";
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("give a valid --email");
if (name.length < 2) fail("give a --name");
const roleName = (values.role ?? "admin").trim().toLowerCase();
if (roleName !== "admin" && roleName !== "manager") fail("--role must be admin or manager");
const role = ROLES[roleName];

const fromEnv = process.env.PLATFORM_ADMIN_PASSWORD;
if (fromEnv !== undefined && fromEnv.length < 12) fail("PLATFORM_ADMIN_PASSWORD must be at least 12 characters");
const password = fromEnv ?? randomBytes(18).toString("base64url");

if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: sslFor(process.env.DATABASE_URL) });

await client.connect();
try {
  const existing = await client.query(
    `select 1 from auth."user" where organization_id is null and email = $1`,
    [email],
  );
  if (existing.rowCount) fail(`a platform account for ${email} already exists`);

  const userId = randomUUID();
  await client.query("BEGIN");
  await client.query(
    `insert into auth."user" (id, organization_id, name, email, email_verified, role)
     values ($1, null, $2, $3, true, $4)`,
    [userId, name, email, role],
  );
  await client.query(
    `insert into auth.account (id, account_id, provider_id, user_id, password)
     values ($1, $2, 'credential', $2, $3)`,
    [randomUUID(), userId, await hashPassword(password)],
  );
  await client.query("COMMIT");

  console.log(`Platform ${roleName} created: ${name} <${email}>`);
  if (fromEnv === undefined) {
    console.log(`Password (shown once, store it now): ${password}`);
  }
  console.log("Sign in at /admin/platform on the root domain.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
