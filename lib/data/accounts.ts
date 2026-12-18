import "server-only";

import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { account, user, verification } from "@/lib/db/schema";
import type { db } from "@/lib/db";
import { HANDOFF_TTL_MS, handoffIdentifier, newHandoffToken } from "@/lib/auth/handoff-token";
import type { Role } from "@/lib/roles";

/**
 * Account creation outside Better Auth's sign-up endpoint.
 *
 * Organisation sign-up and accepted invitations create an account as part of
 * a larger change (the organisation itself, the invitation being used), and
 * that must succeed or fail as one transaction. Better Auth's sign-up runs its
 * own queries and cannot join ours, so these write the same rows it would: a
 * user and a "credential" account holding a password hash made with Better
 * Auth's own hashPassword, so normal sign-in verifies it.
 */

type Tx = Pick<typeof db, "insert">;

export interface NewAccount {
  organizationId: string;
  name: string;
  /** Already trimmed and lowercased. */
  email: string;
  password: string;
  role: Role;
  /**
   * True when creating the account already proved the person reads this
   * inbox (they followed a link emailed to it). Defaults to false.
   */
  emailVerified?: boolean;
}

/** Creates a password account in a workspace; returns the new user id. */
export async function createPasswordAccount(tx: Tx, input: NewAccount): Promise<string> {
  const userId = randomUUID();
  const now = new Date();

  await tx.insert(user).values({
    id: userId,
    organizationId: input.organizationId,
    name: input.name,
    email: input.email,
    emailVerified: input.emailVerified ?? false,
    role: input.role,
    createdAt: now,
    updatedAt: now,
  });

  await tx.insert(account).values({
    id: randomUUID(),
    accountId: userId,
    providerId: "credential",
    userId,
    password: await hashPassword(input.password),
    createdAt: now,
    updatedAt: now,
  });

  return userId;
}

/**
 * Stores a single-use handoff token for `userId` and returns it. The caller
 * redirects to handoffUrl(...) on the workspace's origin, where the handoff
 * endpoint signs the person in (lib/auth/handoff-plugin.ts).
 */
export async function issueHandoffToken(tx: Tx, userId: string): Promise<string> {
  const token = newHandoffToken();
  const now = new Date();
  await tx.insert(verification).values({
    id: randomUUID(),
    identifier: handoffIdentifier(token),
    value: userId,
    expiresAt: new Date(now.getTime() + HANDOFF_TTL_MS),
    createdAt: now,
    updatedAt: now,
  });
  return token;
}
