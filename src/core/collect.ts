// Builds a Snapshot of per-resource usage from GraphQL, then puts names on
// the ids with REST. Field names were verified against the live schema on
// 26 Nov 2026 (docs/FINDINGS.md).
//
// Two quirks shape this file:
//   - scriptName comes back as "__unknown__", so Workers and DOs are matched
//     to scripts through namespaceId and the REST namespaces list instead.
//   - Durable Object data can take ~9 minutes to appear, so the newest
//     SKIP_RECENT_MIN minutes are left out of the window.
import {
  graphql,
  listDoNamespaces,
  listQueues,
  listScripts,
  listWorkerDomains,
  scriptBindings,
  workersSubdomain,
  type CfAuth
} from "./cloudflare.ts";
import type { DoUsage, QueueUsage, Snapshot, WorkerUsage } from "./types.ts";

export const SKIP_RECENT_MIN = 10;
const BASELINE_HOURS = 24;
const LIMIT = 10_000;

const USAGE_QUERY = `query ($accountTag: string, $since: Time, $until: Time) {
  viewer { accounts(filter: { accountTag: $accountTag }) {
    doInv: durableObjectsInvocationsAdaptiveGroups(
      limit: ${LIMIT}, filter: { datetime_geq: $since, datetime_lt: $until }
    ) { dimensions { namespaceId objectId type } sum { requests } }
    doRows: durableObjectsPeriodicGroups(
      limit: ${LIMIT}, filter: { datetime_geq: $since, datetime_lt: $until }
    ) { dimensions { namespaceId } sum { rowsRead rowsWritten } }
    d1: d1QueriesAdaptiveGroups(
      limit: ${LIMIT}, filter: { datetime_geq: $since, datetime_lt: $until },
      orderBy: [sum_rowsRead_DESC]
    ) { dimensions { databaseId query } count sum { rowsRead rowsReturned rowsWritten } }
    qOps: queueMessageOperationsAdaptiveGroups(
      limit: ${LIMIT}, filter: { datetime_geq: $since, datetime_lt: $until }
    ) { dimensions { queueId actionType } sum { billableOperations } }
    qBacklog: queueBacklogAdaptiveGroups(
      limit: ${LIMIT}, filter: { datetime_geq: $since, datetime_lt: $until }
    ) { dimensions { queueId } avg { messages } }
    sub: workersSubrequestsAdaptiveGroups(
      limit: ${LIMIT}, filter: { datetime_geq: $since, datetime_lt: $until }
    ) { dimensions { scriptName hostname } sum { subrequests } }
    inv: workersInvocationsAdaptive(
      limit: ${LIMIT}, filter: { datetime_geq: $since, datetime_lt: $until }
    ) { dimensions { scriptName } sum { requests cpuTimeUs } }
  } }
}`;

type UsageData = {
  viewer: {
    accounts: {
      doInv: {
        dimensions: { namespaceId: string; objectId: string; type: string };
        sum: { requests: number };
      }[];
      doRows: {
        dimensions: { namespaceId: string };
        sum: { rowsRead: number; rowsWritten: number };
      }[];
      d1: {
        dimensions: { databaseId: string; query: string };
        count: number;
        sum: { rowsRead: number; rowsReturned: number; rowsWritten: number };
      }[];
      qOps: {
        dimensions: { queueId: string; actionType: string };
        sum: { billableOperations: number };
      }[];
      qBacklog: {
        dimensions: { queueId: string };
        avg: { messages: number };
      }[];
      sub: {
        dimensions: { scriptName: string; hostname: string };
        sum: { subrequests: number };
      }[];
      inv: {
        dimensions: { scriptName: string };
        sum: { requests: number; cpuTimeUs: number };
      }[];
    }[];
  };
};

async function usage(auth: CfAuth, since: Date, until: Date) {
  const data = await graphql<UsageData>(auth, USAGE_QUERY, {
    since: since.toISOString(),
    until: until.toISOString()
  });
  const acc = data.viewer.accounts[0];
  if (!acc)
    throw new Error("Account not found in analytics. Check CF_ACCOUNT_ID.");
  return acc;
}

export async function collect(
  auth: CfAuth,
  opts: { windowMinutes: number; now?: Date }
): Promise<Snapshot> {
  const now = opts.now ?? new Date();
  const until = new Date(now.getTime() - SKIP_RECENT_MIN * 60_000);
  const since = new Date(until.getTime() - opts.windowMinutes * 60_000);
  const baseSince = new Date(since.getTime() - BASELINE_HOURS * 3_600_000);

  const [cur, base, names] = await Promise.all([
    usage(auth, since, until),
    usage(auth, baseSince, since),
    resourceNames(auth)
  ]);

  const hours = opts.windowMinutes / 60;
  return {
    since: since.toISOString(),
    until: until.toISOString(),
    hours,
    dos: summarizeDos(cur, names),
    d1: cur.d1.map((r) => ({
      databaseId: r.dimensions.databaseId,
      databaseName: names.d1.get(r.dimensions.databaseId) ?? null,
      query: r.dimensions.query,
      count: r.count,
      rowsRead: r.sum.rowsRead,
      rowsReturned: r.sum.rowsReturned,
      rowsWritten: r.sum.rowsWritten
    })),
    queues: summarizeQueues(cur, names),
    workers: summarizeWorkers(cur, names),
    baseline: {
      doAlarmsPerHour: perHour(
        base.doInv
          .filter((r) => r.dimensions.type === "alarm")
          .map((r) => [r.dimensions.namespaceId, r.sum.requests]),
        BASELINE_HOURS
      ),
      d1RowsReadPerHour: perHour(
        base.d1.map((r) => [
          `${r.dimensions.databaseId}\n${r.dimensions.query}`,
          r.sum.rowsRead
        ]),
        BASELINE_HOURS
      ),
      queueWritesPerHour: perHour(
        summarizeQueues(base, names).map((q) => [q.queueId, q.writes]),
        BASELINE_HOURS
      ),
      selfSubrequestsPerHour: perHour(
        summarizeWorkers(base, names).map((w) => [w.script, w.selfSubrequests]),
        BASELINE_HOURS
      )
    }
  };
}

type Account = UsageData["viewer"]["accounts"][number];

// Seen live: WriteMessage, ReadMessage, DeleteMessage (docs/FINDINGS.md).
const isWrite = (actionType: string) => actionType === "WriteMessage";

export function summarizeQueues(
  acc: Pick<Account, "qOps" | "qBacklog">,
  names: Names
): QueueUsage[] {
  const by = new Map<string, QueueUsage>();
  const get = (id: string) => {
    let q = by.get(id);
    if (!q) {
      const n = names.queues.get(id);
      q = {
        queueId: id,
        queueName: n?.name ?? null,
        writes: 0,
        operations: 0,
        backlog: 0,
        consumer: n?.consumer ?? null,
        producers: n?.producers ?? []
      };
      by.set(id, q);
    }
    return q;
  };
  for (const r of acc.qOps) {
    const q = get(r.dimensions.queueId);
    q.operations += r.sum.billableOperations;
    if (isWrite(r.dimensions.actionType)) q.writes += r.sum.billableOperations;
  }
  for (const r of acc.qBacklog) {
    const q = get(r.dimensions.queueId);
    q.backlog = Math.max(q.backlog, r.avg.messages);
  }
  return [...by.values()];
}

// Only scripts that call one of their own hostnames are returned.
export function summarizeWorkers(
  acc: Pick<Account, "sub" | "inv">,
  names: Names
): WorkerUsage[] {
  const by = new Map<string, WorkerUsage>();
  for (const r of acc.sub) {
    const script = r.dimensions.scriptName;
    const host = r.dimensions.hostname.toLowerCase();
    if (!names.hosts.get(script)?.includes(host)) continue;
    let w = by.get(script);
    if (!w) {
      w = {
        script,
        requests: 0,
        cpuTimeUs: 0,
        selfSubrequests: 0,
        selfHosts: []
      };
      by.set(script, w);
    }
    w.selfSubrequests += r.sum.subrequests;
    if (!w.selfHosts.includes(host)) w.selfHosts.push(host);
  }
  for (const r of acc.inv) {
    const w = by.get(r.dimensions.scriptName);
    if (!w) continue;
    w.requests += r.sum.requests;
    w.cpuTimeUs += r.sum.cpuTimeUs;
  }
  return [...by.values()];
}

export function summarizeDos(
  acc: Pick<UsageData["viewer"]["accounts"][number], "doInv" | "doRows">,
  names: Names
): DoUsage[] {
  const by = new Map<string, DoUsage & { perObject: Map<string, number> }>();
  const get = (ns: string) => {
    let d = by.get(ns);
    if (!d) {
      const n = names.dos.get(ns);
      d = {
        namespaceId: ns,
        script: n?.script ?? null,
        className: n?.className ?? null,
        alarms: 0,
        otherInvocations: 0,
        objects: 0,
        topObjects: [],
        rowsRead: 0,
        rowsWritten: 0,
        perObject: new Map()
      };
      by.set(ns, d);
    }
    return d;
  };
  for (const r of acc.doInv) {
    const d = get(r.dimensions.namespaceId);
    if (r.dimensions.type === "alarm") {
      d.alarms += r.sum.requests;
      d.perObject.set(
        r.dimensions.objectId,
        (d.perObject.get(r.dimensions.objectId) ?? 0) + r.sum.requests
      );
    } else {
      d.otherInvocations += r.sum.requests;
    }
  }
  for (const r of acc.doRows) {
    const d = get(r.dimensions.namespaceId);
    d.rowsRead += r.sum.rowsRead;
    d.rowsWritten += r.sum.rowsWritten;
  }
  return [...by.values()].map(({ perObject, ...d }) => ({
    ...d,
    objects: perObject.size,
    topObjects: [...perObject.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([objectId, alarms]) => ({ objectId, alarms }))
  }));
}

function perHour(rows: [string, number][], hours: number) {
  const out: Record<string, number> = {};
  for (const [k, v] of rows) out[k] = (out[k] ?? 0) + v / hours;
  return out;
}

export type Names = {
  dos: Map<string, { script: string | null; className: string | null }>;
  d1: Map<string, string>; // databaseId -> "<binding> in <script>"
  queues: Map<
    string,
    { name: string; consumer: string | null; producers: string[] }
  >;
  hosts: Map<string, string[]>; // script -> its own hostnames
};

async function resourceNames(auth: CfAuth): Promise<Names> {
  // Queues, the workers.dev subdomain and custom domains are optional: an
  // account may not have them, or the token may not cover them.
  const [namespaces, scripts, queueList, subdomain, domains] =
    await Promise.all([
      listDoNamespaces(auth),
      listScripts(auth),
      listQueues(auth).catch(() => []),
      workersSubdomain(auth).catch(() => null),
      listWorkerDomains(auth).catch(() => [])
    ]);
  const dos = new Map(
    namespaces.map((n) => [n.id, { script: n.script, className: n.class }])
  );
  // The D1 database name needs D1 Read, which the default token leaves out.
  // The Worker's own binding name is a good enough label.
  const d1 = new Map<string, string>();
  await Promise.all(
    scripts.slice(0, 50).map(async (s) => {
      for (const b of await scriptBindings(auth, s.id).catch(() => [])) {
        const id = b.database_id ?? b.id;
        if (b.type === "d1" && id && !d1.has(id))
          d1.set(id, `${b.name} in ${s.id}`);
      }
    })
  );
  const queues: Names["queues"] = new Map(
    queueList.map((q) => [
      q.queue_id,
      {
        name: q.queue_name,
        consumer:
          q.consumers?.find((c) => c.type === "worker")?.script ??
          q.consumers?.find((c) => c.type === "worker")?.service ??
          null,
        producers: (q.producers ?? [])
          .filter((p) => p.type === "worker" && p.script)
          .map((p) => p.script as string)
      }
    ])
  );
  const hosts: Names["hosts"] = new Map();
  for (const s of scripts) {
    const own = domains
      .filter((d) => d.service === s.id)
      .map((d) => d.hostname.toLowerCase());
    if (subdomain) own.push(`${s.id}.${subdomain}.workers.dev`.toLowerCase());
    hosts.set(s.id, own);
  }
  return { dos, d1, queues, hosts };
}
