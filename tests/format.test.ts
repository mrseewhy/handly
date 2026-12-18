/**
 * Unit tests for date formatting (lib/format.ts), with "now" pinned.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatDayGroup, formatLongDay, formatRelativeTime, formatTimeLeft, slaPercentUsed } from "../lib/format.ts";

const now = new Date("2026-12-18T12:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

describe("relative times are measured from now", () => {
  it("formats recent moments", () => {
    assert.equal(formatRelativeTime(minutesAgo(0), now), "just now");
    assert.equal(formatRelativeTime(minutesAgo(5), now), "5m ago");
    assert.equal(formatRelativeTime(minutesAgo(180), now), "3h ago");
    assert.equal(formatRelativeTime(minutesAgo(2 * 1440), now), "2d ago");
    assert.equal(formatRelativeTime(minutesAgo(30 * 1440), now), "Nov 18, 2026");
  });

  it("uses the real current time by default", () => {
    assert.equal(formatRelativeTime(new Date(Date.now() - 10 * 60_000)), "10m ago");
  });

  it("names today's long day from the date given", () => {
    assert.equal(formatLongDay(now), "Friday, Dec 18");
  });

  it("groups by day", () => {
    assert.equal(formatDayGroup(minutesAgo(60), now), "Today");
    assert.equal(formatDayGroup(minutesAgo(30 * 60), now), "Yesterday");
    assert.equal(formatDayGroup(minutesAgo(3 * 1440), now), "Dec 15");
  });
});

describe("SLA timers", () => {
  const created = minutesAgo(120);

  it("reports time left and when it is exceeded", () => {
    assert.equal(formatTimeLeft(new Date(now.getTime() + 90 * 60_000), now), "1h left");
    assert.equal(formatTimeLeft(new Date(now.getTime() + 26 * 3_600_000), now), "1d 2h left");
    assert.equal(formatTimeLeft(minutesAgo(1), now), "Time exceeded");
  });

  it("reports how much of the window is used, clamped to 0–100", () => {
    assert.equal(slaPercentUsed(created, new Date(now.getTime() + 120 * 60_000), now), 50);
    assert.equal(slaPercentUsed(created, minutesAgo(60), now), 100);
    assert.equal(slaPercentUsed(new Date(now.getTime() + 60_000), new Date(now.getTime() + 120 * 60_000), now), 0);
  });
});
