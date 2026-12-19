/**
 * Unit tests for the time helpers (lib/format.ts), with "now" pinned.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatDayGroup, formatRelativeTime, formatTimeLeft, slaPercentUsed } from "../lib/format.ts";

const now = new Date("2026-12-19T12:00:00.000Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
const hoursFromNow = (h: number) => new Date(now.getTime() + h * 3_600_000);

describe("formatRelativeTime", () => {
  it("measures against the given now", () => {
    assert.equal(formatRelativeTime(minutesAgo(0), now), "just now");
    assert.equal(formatRelativeTime(minutesAgo(5), now), "5m ago");
    assert.equal(formatRelativeTime(minutesAgo(180), now), "3h ago");
    assert.equal(formatRelativeTime(minutesAgo(2 * 24 * 60), now), "2d ago");
  });

  it("uses the real clock by default, not a fixed date", () => {
    assert.equal(formatRelativeTime(new Date()), "just now");
  });
});

describe("formatTimeLeft", () => {
  it("counts down to the deadline", () => {
    assert.equal(formatTimeLeft(hoursFromNow(8), now), "8h left");
    assert.equal(formatTimeLeft(hoursFromNow(0.5), now), "30m left");
    assert.equal(formatTimeLeft(hoursFromNow(26), now), "1d 2h left");
    assert.equal(formatTimeLeft(hoursFromNow(-1), now), "Time exceeded");
  });

  it("shows about 8 hours for a high-priority ticket opened just now", () => {
    const deadline = new Date(Date.now() + 8 * 3_600_000);
    assert.match(formatTimeLeft(deadline), /^(7|8)h left$/);
  });
});

describe("formatDayGroup", () => {
  it("groups by calendar day", () => {
    assert.equal(formatDayGroup(new Date("2026-12-19T00:30:00Z"), now), "Today");
    assert.equal(formatDayGroup(new Date("2026-12-18T23:30:00Z"), now), "Yesterday");
    assert.equal(formatDayGroup(new Date("2026-12-10T09:00:00Z"), now), "Dec 10");
  });
});

describe("slaPercentUsed", () => {
  it("clamps to 0–100", () => {
    const created = minutesAgo(60);
    assert.equal(slaPercentUsed(created, hoursFromNow(3), now), 25);
    assert.equal(slaPercentUsed(created, hoursFromNow(-1), now), 100);
  });
});
