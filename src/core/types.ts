// Shapes shared by the collector, the detectors and the agent.

// One Durable Object namespace (class) over the scan window.
export type DoUsage = {
  namespaceId: string;
  script: string | null; // from the REST namespaces list; GraphQL reports "__unknown__"
  className: string | null;
  alarms: number; // invocations with type = "alarm"
  otherInvocations: number; // fetch, jsrpc, websocket, ...
  objects: number; // distinct objects that ran alarms
  topObjects: { objectId: string; alarms: number }[];
  rowsRead: number;
  rowsWritten: number;
};

// One normalized D1 query over the scan window.
export type D1QueryUsage = {
  databaseId: string;
  databaseName: string | null;
  query: string; // normalized SQL, bound values replaced with ?
  count: number;
  rowsRead: number;
  rowsReturned: number;
  rowsWritten: number;
};

// One queue over the scan window. Producers and consumer come from the REST
// queues list; no analytics dataset links a queue to the Workers using it.
export type QueueUsage = {
  queueId: string;
  queueName: string | null;
  writes: number; // billable write operations
  operations: number; // all billable operations (write, read, delete, ...)
  backlog: number; // average messages waiting
  consumer: string | null; // Worker script that consumes the queue
  producers: string[]; // Worker scripts with a producer binding
};

// One Worker script's calls to its own hostnames over the scan window.
export type WorkerUsage = {
  script: string;
  requests: number;
  cpuTimeUs: number;
  selfSubrequests: number; // subrequests to its own workers.dev name or domains
  selfHosts: string[];
};

export type Snapshot = {
  since: string; // ISO, start of the scan window
  until: string; // ISO, end of the scan window (the newest minutes are skipped)
  hours: number;
  dos: DoUsage[];
  d1: D1QueryUsage[];
  queues: QueueUsage[];
  workers: WorkerUsage[];
  // Per-hour baselines from the previous day, keyed like the current usage.
  baseline: {
    doAlarmsPerHour: Record<string, number>; // namespaceId -> alarms/hour
    d1RowsReadPerHour: Record<string, number>; // databaseId + "\n" + query -> rows/hour
    queueWritesPerHour: Record<string, number>; // queueId -> writes/hour
    selfSubrequestsPerHour: Record<string, number>; // script -> subrequests/hour
  };
};

export type Pattern =
  | "do_alarm_loop"
  | "d1_full_scan"
  | "queue_loop"
  | "worker_self_fetch";

// A proposed fix. Ouroboros never runs it without an explicit approval.
export type Fix =
  | {
      kind: "rollback_worker";
      script: string;
      fromVersion: string | null;
      toVersion: string | null;
      note: string;
    }
  | {
      kind: "create_index";
      databaseId: string;
      sql: string;
      note: string;
    }
  | {
      kind: "pause_queue";
      queueId: string;
      queueName: string;
      note: string;
    }
  | { kind: "none"; note: string };

export type Finding = {
  key: string; // stable per resource + pattern, used to de-duplicate incidents
  pattern: Pattern;
  resource: string; // human label, e.g. "Durable Object class Prober (worker demo)"
  evidence: Record<string, number | string>;
  costPerHour: number; // estimate, USD
  projectedToMonthEnd: number; // estimate, USD
  severity: "low" | "medium" | "high";
  fix: Fix;
};

export type Thresholds = {
  // DO alarm loop
  minAlarmsPerHour: number;
  alarmShare: number; // alarms / all invocations
  alarmSpikeFactor: number; // vs baseline per hour
  // D1 full scan
  minRowsReadPerHour: number;
  minReadReturnRatio: number;
  // Queue feedback loop
  minQueueWritesPerHour: number;
  queueSpikeFactor: number;
  // Worker calling itself
  minSelfFetchesPerHour: number;
  selfFetchSpikeFactor: number;
};

// Demo mode uses low thresholds so the small, capped demo app trips them.
export const DEMO_THRESHOLDS: Thresholds = {
  minAlarmsPerHour: 60,
  alarmShare: 0.9,
  alarmSpikeFactor: 5,
  minRowsReadPerHour: 5_000,
  minReadReturnRatio: 100,
  minQueueWritesPerHour: 300,
  queueSpikeFactor: 5,
  minSelfFetchesPerHour: 300,
  selfFetchSpikeFactor: 5
};

export const DEFAULT_THRESHOLDS: Thresholds = {
  minAlarmsPerHour: 10_000,
  alarmShare: 0.9,
  alarmSpikeFactor: 10,
  minRowsReadPerHour: 10_000_000,
  minReadReturnRatio: 1_000,
  minQueueWritesPerHour: 100_000,
  queueSpikeFactor: 10,
  minSelfFetchesPerHour: 100_000,
  selfFetchSpikeFactor: 10
};
