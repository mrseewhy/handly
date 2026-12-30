import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { directDatabaseUrl } from "../lib/db/direct-url.ts";

describe("directDatabaseUrl", () => {
  it("removes Neon's pooler suffix and keeps everything else", () => {
    assert.equal(
      directDatabaseUrl({
        DATABASE_URL: "postgresql://u:p%40-pooler@ep-cool-sun-123-pooler.us-east-2.aws.neon.tech:5432/neondb?sslmode=require",
      }),
      "postgresql://u:p%40-pooler@ep-cool-sun-123.us-east-2.aws.neon.tech:5432/neondb?sslmode=require",
    );
  });

  it("leaves direct and non-Neon URLs unchanged", () => {
    for (const url of [
      "postgresql://u:p@ep-cool-sun-123.us-east-2.aws.neon.tech/neondb?sslmode=require",
      "postgres://postgres:postgres@localhost:5432/handly?sslmode=disable",
      "postgres://u:p@db-pooler.example.com/handly",
    ]) {
      assert.equal(directDatabaseUrl({ DATABASE_URL: url }), url);
    }
  });

  it("prefers DATABASE_URL_UNPOOLED, unless it is blank", () => {
    const pooled = { DATABASE_URL: "postgres://pooled/handly" };
    assert.equal(directDatabaseUrl({ ...pooled, DATABASE_URL_UNPOOLED: "postgres://direct/handly" }), "postgres://direct/handly");
    assert.equal(directDatabaseUrl({ ...pooled, DATABASE_URL_UNPOOLED: " " }), "postgres://pooled/handly");
  });

  it("is undefined when no database is configured", () => {
    assert.equal(directDatabaseUrl({}), undefined);
  });
});
