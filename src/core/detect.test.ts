// Run with: npm test  (Node's built-in test runner, no extra dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, suggestIndex } from "./detect.ts";
import { DEMO_THRESHOLDS, type Snapshot } from "./types.ts";

const now = new Date("2026-11-26T12:00:00Z");

const emptyBaseline: Snapshot["baseline"] = {
  doAlarmsPerHour: {},
  d1RowsReadPerHour: {},
  queueWritesPerHour: {},
  selfSubrequestsPerHour: {}
};

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    since: "2026-11-26T11:00:00Z",
    until: "2026-11-26T12:00:00Z",
    hours: 1,
    dos: [],
    d1: [],
    queues: [],
    workers: [],
    ...over,
    baseline: { ...emptyBaseline, ...over.baseline }
  };
}

const loopingDo = {
  namespaceId: "ns1",
  script: "demo",
  className: "Ticker",
  alarms: 7200, // one every half second
  otherInvocations: 3,
  objects: 1,
  topObjects: [{ objectId: "obj1", alarms: 7200 }],
  rowsRead: 7200,
  rowsWritten: 7200
};

test("flags a Durable Object that runs alarms with almost no other calls", () => {
  const [f, ...rest] = detect(snap({ dos: [loopingDo] }), DEMO_THRESHOLDS, now);
  assert.equal(rest.length, 0);
  assert.equal(f.pattern, "do_alarm_loop");
  assert.equal(f.resource, "Durable Object class Ticker (Worker demo)");
  assert.equal(f.fix.kind, "rollback_worker");
  // 7203 requests * $0.15/M + 7200 rows read * $0.001/M + 7200 rows written * $1/M
  assert.ok(Math.abs(f.costPerHour - 0.0082) < 0.0001, String(f.costPerHour));
  // 4.5 days (108 hours) are left in November at noon on the 26th.
  assert.ok(Math.abs(f.projectedToMonthEnd - f.costPerHour * 108) < 1e-9);
});

test("ignores a busy Durable Object whose alarms are a small share of its work", () => {
  const busy = { ...loopingDo, otherInvocations: 100_000 };
  assert.deepEqual(detect(snap({ dos: [busy] }), DEMO_THRESHOLDS, now), []);
});

test("ignores steady alarm traffic that matches the baseline", () => {
  const s = snap({
    dos: [loopingDo],
    baseline: { ...emptyBaseline, doAlarmsPerHour: { ns1: 7000 } }
  });
  assert.deepEqual(detect(s, DEMO_THRESHOLDS, now), []);
});

test("flags a D1 query that reads hundreds of rows per row returned", () => {
  // The probe run on 26 Nov: 20 calls, 10,000 rows read, 20 returned.
  const q = {
    databaseId: "db1",
    databaseName: "demo-db",
    query: "SELECT id FROM items WHERE tag = ?",
    count: 20,
    rowsRead: 10_000,
    rowsReturned: 20,
    rowsWritten: 0
  };
  const [f] = detect(snap({ d1: [q] }), DEMO_THRESHOLDS, now);
  assert.equal(f.pattern, "d1_full_scan");
  assert.equal(f.evidence.rowsReadPerReturned, 500);
  assert.deepEqual(f.fix, {
    kind: "create_index",
    databaseId: "db1",
    sql: "CREATE INDEX IF NOT EXISTS idx_items_tag ON items(tag);",
    note: f.fix.kind === "create_index" ? f.fix.note : ""
  });
});

test("ignores a D1 query that returns most of what it reads", () => {
  const q = {
    databaseId: "db1",
    databaseName: null,
    query: "SELECT * FROM items WHERE id = ?",
    count: 10_000,
    rowsRead: 10_000,
    rowsReturned: 10_000,
    rowsWritten: 0
  };
  assert.deepEqual(detect(snap({ d1: [q] }), DEMO_THRESHOLDS, now), []);
});

test("suggestIndex handles common shapes and refuses joins", () => {
  assert.equal(
    suggestIndex('SELECT * FROM "users" WHERE email = ? LIMIT 1'),
    "CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);"
  );
  assert.equal(
    suggestIndex(
      "SELECT id FROM posts WHERE author_id = ? AND created_at > ? ORDER BY created_at"
    ),
    "CREATE INDEX IF NOT EXISTS idx_posts_author_id_created_at ON posts(author_id, created_at);"
  );
  assert.equal(
    suggestIndex("SELECT * FROM a JOIN b ON a.id = b.a_id WHERE b.x = ?"),
    null
  );
  assert.equal(suggestIndex("SELECT COUNT(*) FROM items"), null);
});

const loopingQueue = {
  queueId: "q1",
  queueName: "jobs",
  writes: 3600,
  operations: 10_800, // write, read and delete for each message
  backlog: 2,
  consumer: "worker-a",
  producers: ["worker-a"]
};

test("flags a queue whose consumer also produces into it", () => {
  const [f, ...rest] = detect(
    snap({ queues: [loopingQueue] }),
    DEMO_THRESHOLDS,
    now
  );
  assert.equal(rest.length, 0);
  assert.equal(f.pattern, "queue_loop");
  assert.equal(f.fix.kind, "pause_queue");
  // 10,800 operations * $0.40/M
  assert.ok(Math.abs(f.costPerHour - 0.00432) < 1e-9, String(f.costPerHour));
});

test("ignores a busy queue fed by a different Worker", () => {
  const q = { ...loopingQueue, producers: ["worker-b"] };
  assert.deepEqual(detect(snap({ queues: [q] }), DEMO_THRESHOLDS, now), []);
});

test("ignores a self-producing queue running at its usual rate", () => {
  const s = snap({
    queues: [loopingQueue],
    baseline: { ...emptyBaseline, queueWritesPerHour: { q1: 3000 } }
  });
  assert.deepEqual(detect(s, DEMO_THRESHOLDS, now), []);
});

const selfCaller = {
  script: "api",
  requests: 2000,
  cpuTimeUs: 2_000_000,
  selfSubrequests: 1800,
  selfHosts: ["api.example.workers.dev"]
};

test("flags a Worker that keeps calling its own hostname", () => {
  const [f, ...rest] = detect(
    snap({ workers: [selfCaller] }),
    DEMO_THRESHOLDS,
    now
  );
  assert.equal(rest.length, 0);
  assert.equal(f.pattern, "worker_self_fetch");
  assert.equal(f.resource, "Worker api");
  assert.equal(f.fix.kind, "rollback_worker");
  assert.equal(f.evidence.selfShareOfRequests, 0.9);
});

test("ignores a Worker that calls itself a few times", () => {
  const w = { ...selfCaller, selfSubrequests: 20 };
  assert.deepEqual(detect(snap({ workers: [w] }), DEMO_THRESHOLDS, now), []);
});
