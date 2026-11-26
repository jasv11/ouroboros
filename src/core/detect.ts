// Rule-based detectors. Rules decide WHAT is wrong and WHERE; the LLM only
// explains a finding afterwards, so it cannot invent an incident.
import {
  d1Cost,
  doCost,
  hoursLeftInMonth,
  queueCost,
  workerCost
} from "./pricing.ts";
import type {
  D1QueryUsage,
  DoUsage,
  Finding,
  Fix,
  QueueUsage,
  Snapshot,
  Thresholds,
  WorkerUsage
} from "./types.ts";

export function detect(
  snap: Snapshot,
  t: Thresholds,
  now = new Date()
): Finding[] {
  return [
    ...snap.dos.flatMap((d) => doAlarmLoop(d, snap, t, now)),
    ...snap.d1.flatMap((q) => d1FullScan(q, snap, t, now)),
    ...snap.queues.flatMap((q) => queueLoop(q, snap, t, now)),
    ...snap.workers.flatMap((w) => workerSelfFetch(w, snap, t, now))
  ];
}

// A Durable Object class whose objects keep running alarms while almost
// nothing else calls them: the alarm re-arms itself instead of doing a job
// once. Real case: onStart() called setAlarm() on every wake.
export function doAlarmLoop(
  d: DoUsage,
  snap: Snapshot,
  t: Thresholds,
  now: Date
): Finding[] {
  const total = d.alarms + d.otherInvocations;
  if (total === 0 || snap.hours <= 0) return [];
  const alarmsPerHour = d.alarms / snap.hours;
  const share = d.alarms / total;
  const baseline = snap.baseline.doAlarmsPerHour[d.namespaceId] ?? 0;
  const spike = baseline > 0 ? alarmsPerHour / baseline : Infinity;

  if (alarmsPerHour < t.minAlarmsPerHour) return [];
  if (share < t.alarmShare) return [];
  if (spike < t.alarmSpikeFactor) return [];

  // setAlarm() is billed as a row written, so rowsWritten already covers it.
  const costPerHour =
    doCost({
      requests: total,
      rowsRead: d.rowsRead,
      rowsWritten: d.rowsWritten
    }) / snap.hours;
  const label = d.className
    ? `Durable Object class ${d.className}${d.script ? ` (Worker ${d.script})` : ""}`
    : `Durable Object namespace ${d.namespaceId}`;

  const fix: Fix = d.script
    ? {
        kind: "rollback_worker",
        script: d.script,
        fromVersion: null, // filled in by the agent from the deployments API
        toVersion: null,
        note: "Roll the Worker back to the version before the loop started. Alarms already set will still fire once, but a version that doesn't re-arm them stops the loop. Rollback is blocked if the Durable Object migrations changed between versions."
      }
    : {
        kind: "none",
        note: "Could not match this namespace to a Worker script."
      };

  return [
    {
      key: `do_alarm_loop:${d.namespaceId}`,
      pattern: "do_alarm_loop",
      resource: label,
      evidence: {
        alarmsPerHour: round(alarmsPerHour),
        alarmShare: round(share, 3),
        baselineAlarmsPerHour: round(baseline),
        objectsWithAlarms: d.objects,
        otherInvocations: d.otherInvocations,
        rowsWritten: d.rowsWritten,
        topObject: d.topObjects[0]?.objectId ?? "",
        windowHours: round(snap.hours, 2)
      },
      costPerHour,
      projectedToMonthEnd: costPerHour * hoursLeftInMonth(now),
      severity: severity(costPerHour, spike),
      fix
    }
  ];
}

// A D1 query that reads far more rows than it returns: usually a WHERE on a
// column with no index, so every call scans the whole table. D1 bills rows
// read, not rows returned.
export function d1FullScan(
  q: D1QueryUsage,
  snap: Snapshot,
  t: Thresholds,
  now: Date
): Finding[] {
  if (snap.hours <= 0) return [];
  const rowsReadPerHour = q.rowsRead / snap.hours;
  const ratio = q.rowsRead / Math.max(1, q.rowsReturned);
  if (rowsReadPerHour < t.minRowsReadPerHour) return [];
  if (ratio < t.minReadReturnRatio) return [];

  const costPerHour = d1Cost(q) / snap.hours;
  const baseline =
    snap.baseline.d1RowsReadPerHour[`${q.databaseId}\n${q.query}`] ?? 0;
  const index = suggestIndex(q.query);
  const fix: Fix = index
    ? {
        kind: "create_index",
        databaseId: q.databaseId,
        sql: index,
        note: "Adding this index lets D1 find matching rows without reading the whole table. Check it with EXPLAIN QUERY PLAN first."
      }
    : {
        kind: "none",
        note: "Could not work out which column needs an index from the query text."
      };

  return [
    {
      key: `d1_full_scan:${q.databaseId}:${hash(q.query)}`,
      pattern: "d1_full_scan",
      resource: `D1 database ${q.databaseName ?? q.databaseId}`,
      evidence: {
        query: q.query,
        calls: q.count,
        rowsRead: q.rowsRead,
        rowsReturned: q.rowsReturned,
        rowsReadPerReturned: round(ratio),
        rowsReadPerHour: round(rowsReadPerHour),
        baselineRowsReadPerHour: round(baseline),
        windowHours: round(snap.hours, 2)
      },
      costPerHour,
      projectedToMonthEnd: costPerHour * hoursLeftInMonth(now),
      severity: severity(
        costPerHour,
        baseline > 0 ? rowsReadPerHour / baseline : Infinity
      ),
      fix
    }
  ];
}

// A Worker that consumes a queue and also produces into it, with writes far
// above their usual rate: each message it handles sends another one back, so
// the queue never drains. Real case: about four weeks before anyone noticed.
export function queueLoop(
  q: QueueUsage,
  snap: Snapshot,
  t: Thresholds,
  now: Date
): Finding[] {
  if (snap.hours <= 0 || !q.consumer || !q.producers.includes(q.consumer))
    return [];
  const writesPerHour = q.writes / snap.hours;
  const baseline = snap.baseline.queueWritesPerHour[q.queueId] ?? 0;
  const spike = baseline > 0 ? writesPerHour / baseline : Infinity;
  if (writesPerHour < t.minQueueWritesPerHour) return [];
  if (spike < t.queueSpikeFactor) return [];

  const costPerHour = queueCost(q) / snap.hours;
  const name = q.queueName ?? q.queueId;
  return [
    {
      key: `queue_loop:${q.queueId}`,
      pattern: "queue_loop",
      resource: `Queue ${name} (consumed and produced by Worker ${q.consumer})`,
      evidence: {
        writesPerHour: round(writesPerHour),
        operationsPerHour: round(q.operations / snap.hours),
        baselineWritesPerHour: round(baseline),
        averageBacklog: round(q.backlog),
        consumer: q.consumer,
        windowHours: round(snap.hours, 2)
      },
      costPerHour,
      projectedToMonthEnd: costPerHour * hoursLeftInMonth(now),
      severity: severity(costPerHour, spike),
      fix: {
        kind: "pause_queue",
        queueId: q.queueId,
        queueName: name,
        note: "Pause delivery on this queue. The consumer stops running, so it stops sending new messages. Messages already queued wait until delivery resumes or they expire. Change the consumer so it doesn't send into the queue it reads, then resume delivery."
      }
    }
  ];
}

// A Worker whose subrequests go to its own hostname, far above their usual
// rate: each request makes another request to itself.
export function workerSelfFetch(
  w: WorkerUsage,
  snap: Snapshot,
  t: Thresholds,
  now: Date
): Finding[] {
  if (snap.hours <= 0 || w.selfSubrequests === 0) return [];
  const perHour = w.selfSubrequests / snap.hours;
  const baseline = snap.baseline.selfSubrequestsPerHour[w.script] ?? 0;
  const spike = baseline > 0 ? perHour / baseline : Infinity;
  if (perHour < t.minSelfFetchesPerHour) return [];
  if (spike < t.selfFetchSpikeFactor) return [];

  const costPerHour = workerCost(w) / snap.hours;
  return [
    {
      key: `worker_self_fetch:${w.script}`,
      pattern: "worker_self_fetch",
      resource: `Worker ${w.script}`,
      evidence: {
        selfSubrequestsPerHour: round(perHour),
        baselineSelfSubrequestsPerHour: round(baseline),
        requestsPerHour: round(w.requests / snap.hours),
        selfShareOfRequests: round(
          w.selfSubrequests / Math.max(1, w.requests),
          3
        ),
        hostnames: w.selfHosts.join(", "),
        windowHours: round(snap.hours, 2)
      },
      costPerHour,
      projectedToMonthEnd: costPerHour * hoursLeftInMonth(now),
      severity: severity(costPerHour, spike),
      fix: {
        kind: "rollback_worker",
        script: w.script,
        fromVersion: null,
        toVersion: null,
        note: "Roll the Worker back to the version before it started calling itself. Rollback is blocked if bindings or Durable Object migrations changed between versions."
      }
    }
  ];
}

// Suggest an index for the simple, common case: equality or range filters on
// one table. Returns null for anything it can't read with confidence.
export function suggestIndex(sql: string): string | null {
  const f = filteredColumns(sql);
  if (!f) return null;
  const cols = f.columns.join(", ");
  return `CREATE INDEX IF NOT EXISTS idx_${f.table}_${f.columns.join("_")} ON ${f.table}(${cols});`;
}

/** The table and WHERE columns of a simple single-table query, or null. */
export function filteredColumns(
  sql: string
): { table: string; columns: string[] } | null {
  const s = sql.replace(/\s+/g, " ").trim();
  const from = /\bfrom\s+["`[]?(\w+)["`\]]?/i.exec(s);
  const where =
    /\bwhere\s+(.+?)(?:\border\s+by\b|\bgroup\s+by\b|\blimit\b|$)/i.exec(s);
  if (!from || !where || /\bjoin\b/i.test(s)) return null;
  const columns: string[] = [];
  for (const m of where[1].matchAll(
    /["`[]?(\w+)["`\]]?\s*(?:=|<|>|<=|>=|\bin\b|\blike\b)/gi
  )) {
    if (!columns.includes(m[1]) && !/^\d/.test(m[1])) columns.push(m[1]);
  }
  if (columns.length === 0 || columns.length > 3) return null;
  return { table: from[1], columns };
}

function severity(costPerHour: number, spike: number): Finding["severity"] {
  if (costPerHour >= 1 || (costPerHour >= 0.1 && spike >= 50)) return "high";
  if (costPerHour >= 0.01 || spike >= 20) return "medium";
  return "low";
}

const round = (n: number, places = 0) => {
  if (!Number.isFinite(n)) return n;
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
