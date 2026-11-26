import { test } from "node:test";
import assert from "node:assert/strict";
import { planScan, type KnownIncident } from "./incidents.ts";
import type { Finding } from "./types.ts";

const now = new Date("2026-11-26T12:00:00Z");
const minutesAgo = (m: number) =>
  new Date(now.getTime() - m * 60_000).toISOString();

const finding = (key: string): Finding => ({
  key,
  pattern: "do_alarm_loop",
  resource: "Durable Object class Ticker",
  evidence: {},
  costPerHour: 0.01,
  projectedToMonthEnd: 1,
  severity: "medium",
  fix: { kind: "none", note: "" }
});

const known = (k: Partial<KnownIncident> = {}): KnownIncident => ({
  id: "i1",
  key: "a",
  status: "awaiting_approval",
  lastSeen: minutesAgo(5),
  appliedAt: null,
  ...k
});

test("opens an incident for a new finding", () => {
  const plan = planScan([finding("a")], [], now);
  assert.equal(plan.open.length, 1);
  assert.equal(plan.update.length, 0);
});

test("updates a rejected incident instead of reopening it", () => {
  const plan = planScan([finding("a")], [known({ status: "rejected" })], now);
  assert.deepEqual(
    plan.update.map((u) => u.id),
    ["i1"]
  );
  assert.equal(plan.open.length, 0);
});

test("opens a new incident after an hour of quiet", () => {
  const plan = planScan(
    [finding("a")],
    [known({ lastSeen: minutesAgo(90) })],
    now
  );
  assert.equal(plan.open.length, 1);
});

test("opens a new incident when a resolved one comes back", () => {
  const plan = planScan([finding("a")], [known({ status: "resolved" })], now);
  assert.equal(plan.open.length, 1);
});

test("judges an applied fix only after the waiting period", () => {
  const early = known({ status: "applied", appliedAt: minutesAgo(5) });
  assert.deepEqual(planScan([], [early], now).resolved, []);

  const late = known({ status: "applied", appliedAt: minutesAgo(25) });
  assert.deepEqual(planScan([], [late], now).resolved, ["i1"]);
  assert.deepEqual(planScan([finding("a")], [late], now).stillHappening, [
    "i1"
  ]);
});
