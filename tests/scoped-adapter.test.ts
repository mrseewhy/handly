/**
 * Unit tests for the workspace-scoped Better Auth adapter.
 * See lib/auth/scoped-adapter.ts and docs/multi-tenancy.md §5.1.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { scopeAdapterToWorkspace, type DBAdapter } from "../lib/auth/scoped-adapter.ts";

type Call = { method: string; args: Record<string, unknown> };

/**
 * A fake adapter that records every call and returns canned rows, so the
 * tests can see exactly what the wrapper passed through.
 */
function fakeAdapter(rows: { findOne?: unknown; findMany?: unknown[] } = {}) {
  const calls: Call[] = [];
  const record =
    (method: string, result: unknown = null) =>
    async (args: Record<string, unknown>) => {
      calls.push({ method, args });
      return result;
    };

  const methods = {
    id: "fake",
    create: async (args: Record<string, unknown>) => {
      calls.push({ method: "create", args });
      return args.data;
    },
    findOne: record("findOne", rows.findOne ?? null),
    findMany: record("findMany", rows.findMany ?? []),
    count: record("count", 0),
    update: record("update"),
    updateMany: record("updateMany", 0),
    delete: record("delete"),
    deleteMany: record("deleteMany", 0),
    consumeOne: record("consumeOne"),
    incrementOne: record("incrementOne"),
  };
  const adapter = {
    ...methods,
    transaction: async (callback: (trx: unknown) => Promise<unknown>) => callback(methods),
  } as unknown as DBAdapter;

  return { adapter, calls };
}

const ORG = "org_acme";
const scopeClause = { field: "organizationId", operator: "eq", value: ORG, connector: "AND" };

describe("scopeAdapterToWorkspace", () => {
  it("adds the workspace to every user query", async () => {
    const { adapter, calls } = fakeAdapter();
    const scoped = scopeAdapterToWorkspace(adapter, ORG);
    const byEmail = [{ field: "email", value: "jane@example.com" }];

    await scoped.findOne({ model: "user", where: byEmail });
    await scoped.findMany({ model: "user", where: byEmail });
    await scoped.count({ model: "user", where: byEmail });
    await scoped.update({ model: "user", where: byEmail, update: { name: "J" } });
    await scoped.updateMany({ model: "user", where: byEmail, update: { name: "J" } });
    await scoped.delete({ model: "user", where: byEmail });
    await scoped.deleteMany({ model: "user", where: byEmail });
    await scoped.consumeOne({ model: "user", where: byEmail });
    await scoped.incrementOne({ model: "user", where: byEmail, increment: {} });

    assert.equal(calls.length, 9);
    for (const call of calls) {
      assert.deepEqual(call.args.where, [...byEmail, scopeClause], call.method);
    }
  });

  it("scopes user queries that had no where clause", async () => {
    const { adapter, calls } = fakeAdapter();
    await scopeAdapterToWorkspace(adapter, ORG).findMany({ model: "user" });
    assert.deepEqual(calls[0].args.where, [scopeClause]);
  });

  it("keeps OR clauses inside the workspace by adding an AND clause", async () => {
    const { adapter, calls } = fakeAdapter();
    const either = [
      { field: "email", value: "a@example.com", connector: "OR" as const },
      { field: "email", value: "b@example.com", connector: "OR" as const },
    ];
    await scopeAdapterToWorkspace(adapter, ORG).findMany({ model: "user", where: either });
    assert.deepEqual(calls[0].args.where, [...either, scopeClause]);
  });

  it("creates users in the workspace, overriding any value passed in", async () => {
    const { adapter, calls } = fakeAdapter();
    await scopeAdapterToWorkspace(adapter, ORG).create({
      model: "user",
      data: { name: "Jane", email: "jane@example.com", organizationId: "org_other" },
    });
    assert.equal((calls[0].args.data as Record<string, unknown>).organizationId, ORG);
  });

  it("scopes platform staff with a null workspace", async () => {
    const { adapter, calls } = fakeAdapter();
    await scopeAdapterToWorkspace(adapter, null).findOne({
      model: "user",
      where: [{ field: "id", value: "u1" }],
    });
    assert.deepEqual((calls[0].args.where as unknown[]).at(-1), { ...scopeClause, value: null });
  });

  it("leaves other models' queries alone", async () => {
    const { adapter, calls } = fakeAdapter();
    const scoped = scopeAdapterToWorkspace(adapter, ORG);
    const byToken = [{ field: "token", value: "t" }];
    await scoped.findOne({ model: "session", where: byToken });
    await scoped.create({ model: "verification", data: { identifier: "x", value: "y" } });
    assert.deepEqual(calls[0].args.where, byToken);
    assert.deepEqual(calls[1].args.data, { identifier: "x", value: "y" });
  });

  it("drops a session whose joined user belongs to another workspace", async () => {
    const foreign = { id: "s1", token: "t", user: { id: "u1", organizationId: "org_globex" } };
    const { adapter } = fakeAdapter({ findOne: foreign });
    const result = await scopeAdapterToWorkspace(adapter, ORG).findOne({
      model: "session",
      where: [{ field: "token", value: "t" }],
      join: { user: true },
    });
    assert.equal(result, null);
  });

  it("keeps a session whose joined user is in the workspace", async () => {
    const own = { id: "s1", token: "t", user: { id: "u1", organizationId: ORG } };
    const { adapter } = fakeAdapter({ findOne: own });
    const result = await scopeAdapterToWorkspace(adapter, ORG).findOne({
      model: "session",
      where: [{ field: "token", value: "t" }],
      join: { user: true },
    });
    assert.deepEqual(result, own);
  });

  it("drops a joined row whose user is missing", async () => {
    const { adapter } = fakeAdapter({ findOne: { id: "s1", user: null } });
    const result = await scopeAdapterToWorkspace(adapter, ORG).findOne({
      model: "session",
      where: [{ field: "token", value: "t" }],
      join: { user: true },
    });
    assert.equal(result, null);
  });

  it("filters joined rows from other workspaces out of lists", async () => {
    const rows = [
      { id: "s1", user: { organizationId: ORG } },
      { id: "s2", user: { organizationId: "org_globex" } },
    ];
    const { adapter } = fakeAdapter({ findMany: rows });
    const result = await scopeAdapterToWorkspace(adapter, ORG).findMany({
      model: "session",
      join: { user: true },
    });
    assert.deepEqual(result, [rows[0]]);
  });

  it("scopes queries made inside a transaction", async () => {
    const { adapter, calls } = fakeAdapter();
    await scopeAdapterToWorkspace(adapter, ORG).transaction(async (trx) => {
      await trx.findOne({ model: "user", where: [{ field: "id", value: "u1" }] });
    });
    assert.deepEqual((calls[0].args.where as unknown[]).at(-1), scopeClause);
  });
});
