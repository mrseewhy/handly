import type { drizzleAdapter } from "better-auth/adapters/drizzle";

/**
 * Narrows a Better Auth database adapter to one workspace.
 *
 * Accounts belong to exactly one workspace (docs/multi-tenancy.md §5.1), but
 * Better Auth assumes one global pool of users: sign-in, sign-up's "already
 * exists" check and password reset all look users up by email or id alone.
 * Wrapping the adapter makes every one of those lookups workspace-scoped
 * without touching Better Auth itself:
 *
 * - every query on `user` gets `AND organizationId = <workspace>`, and every
 *   new user is created in the workspace, whatever the caller passed;
 * - a session or account read that joins its user is dropped when that user
 *   belongs to another workspace, so a session token from one workspace is
 *   worthless on another even if it were copied across.
 *
 * Sessions, accounts and verification rows reach users only through
 * `user_id`, so scoping `user` scopes them too.
 *
 * Pure module (no server-only imports) so it can be unit-tested against a
 * fake adapter.
 */

type DrizzleAdapterFactory = ReturnType<typeof drizzleAdapter>;
export type DBAdapter = ReturnType<DrizzleAdapterFactory>;
type DBTransactionAdapter = Omit<DBAdapter, "transaction">;
type Where = Parameters<DBAdapter["findOne"]>[0]["where"][number];

const USER_MODEL = "user";
const ORG_FIELD = "organizationId";

/** `null` scopes to platform staff (accounts with no workspace). */
export type WorkspaceScope = string | null;

function scopedWhere(where: Where[] | undefined, organizationId: WorkspaceScope): Where[] {
  // Better Auth's Drizzle adapter builds AND(and-clauses, OR(or-clauses)),
  // so one more AND clause always narrows the result, never widens it.
  return [
    ...(where ?? []),
    { field: ORG_FIELD, operator: "eq", value: organizationId, connector: "AND" },
  ];
}

/** The joined user of a session/account row, when the query asked for one. */
function joinedUser(row: unknown): { organizationId?: unknown } | null | undefined {
  if (!row || typeof row !== "object" || !(USER_MODEL in row)) return undefined;
  return (row as Record<string, unknown>)[USER_MODEL] as { organizationId?: unknown } | null;
}

/** False when a row carries a joined user from another workspace. */
function joinInScope(row: unknown, organizationId: WorkspaceScope): boolean {
  const user = joinedUser(row);
  if (user === undefined) return true; // no join: nothing to check
  if (user === null) return false;
  return (user.organizationId ?? null) === organizationId;
}

function scopeMethods(inner: DBTransactionAdapter, organizationId: WorkspaceScope): DBTransactionAdapter {
  const isUser = (model: string) => model === USER_MODEL;

  return {
    ...inner,

    create: (args) => {
      if (!isUser(args.model)) return inner.create(args);
      const data = { ...args.data, [ORG_FIELD]: organizationId } as unknown as typeof args.data;
      return inner.create({ ...args, data });
    },

    findOne: async <T>(args: Parameters<DBAdapter["findOne"]>[0]): Promise<T | null> => {
      if (isUser(args.model)) {
        return inner.findOne<T>({ ...args, where: scopedWhere(args.where, organizationId) });
      }
      const row = await inner.findOne<T>(args);
      return joinInScope(row, organizationId) ? row : null;
    },

    findMany: async <T>(args: Parameters<DBAdapter["findMany"]>[0]): Promise<T[]> => {
      if (isUser(args.model)) {
        return inner.findMany<T>({ ...args, where: scopedWhere(args.where, organizationId) });
      }
      const rows = await inner.findMany<T>(args);
      return rows.filter((row) => joinInScope(row, organizationId));
    },

    count: (args) =>
      inner.count(isUser(args.model) ? { ...args, where: scopedWhere(args.where, organizationId) } : args),

    update: (args) =>
      inner.update(isUser(args.model) ? { ...args, where: scopedWhere(args.where, organizationId) } : args),

    updateMany: (args) =>
      inner.updateMany(
        isUser(args.model) ? { ...args, where: scopedWhere(args.where, organizationId) } : args,
      ),

    delete: (args) =>
      inner.delete(isUser(args.model) ? { ...args, where: scopedWhere(args.where, organizationId) } : args),

    deleteMany: (args) =>
      inner.deleteMany(
        isUser(args.model) ? { ...args, where: scopedWhere(args.where, organizationId) } : args,
      ),

    consumeOne: (args) =>
      inner.consumeOne(
        isUser(args.model) ? { ...args, where: scopedWhere(args.where, organizationId) } : args,
      ),

    incrementOne: (args) =>
      inner.incrementOne(
        isUser(args.model) ? { ...args, where: scopedWhere(args.where, organizationId) } : args,
      ),
  };
}

/** Wraps an adapter (and any transaction it opens) so it only sees one workspace's users. */
export function scopeAdapterToWorkspace(inner: DBAdapter, organizationId: WorkspaceScope): DBAdapter {
  return {
    ...scopeMethods(inner, organizationId),
    transaction: (callback) =>
      inner.transaction((trx) => callback(scopeMethods(trx, organizationId))),
  };
}
