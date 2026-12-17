/**
 * Unit tests for the ticket lifecycle rules used by updateTicket/createTicket.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolvedAtFor, SLA_HOURS, slaDeadlineFor } from "../lib/ticket-rules.ts";

const opened = new Date("2026-12-01T09:00:00Z");
const now = new Date("2026-12-02T12:00:00Z");

describe("slaDeadlineFor", () => {
  it("measures the deadline from when the ticket was opened", () => {
    assert.equal(slaDeadlineFor(opened, "urgent").toISOString(), "2026-12-01T13:00:00.000Z");
    assert.equal(slaDeadlineFor(opened, "low").toISOString(), "2026-12-04T09:00:00.000Z");
  });

  it("shortens the deadline when the priority goes up", () => {
    assert.ok(slaDeadlineFor(opened, "urgent") < slaDeadlineFor(opened, "low"));
  });

  it("has a window for every priority", () => {
    assert.deepEqual(Object.keys(SLA_HOURS).sort(), ["high", "low", "medium", "urgent"]);
  });
});

describe("resolvedAtFor", () => {
  it("stamps the time when a live ticket is resolved or closed", () => {
    assert.equal(resolvedAtFor("open", "resolved", now), now);
    assert.equal(resolvedAtFor("in_progress", "closed", now), now);
  });

  it("keeps the original time when moving between resolved and closed", () => {
    assert.equal(resolvedAtFor("resolved", "closed", now), undefined);
    assert.equal(resolvedAtFor("closed", "resolved", now), undefined);
  });

  it("clears the time whenever a done ticket goes back to any live status", () => {
    for (const to of ["open", "in_progress", "pending", "on_hold"] as const) {
      assert.equal(resolvedAtFor("resolved", to, now), null, `resolved -> ${to}`);
      assert.equal(resolvedAtFor("closed", to, now), null, `closed -> ${to}`);
    }
  });

  it("leaves it alone between live statuses and when nothing changes", () => {
    assert.equal(resolvedAtFor("open", "pending", now), undefined);
    assert.equal(resolvedAtFor("resolved", "resolved", now), undefined);
  });
});
