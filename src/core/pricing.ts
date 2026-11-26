// Workers Paid list prices, used only to estimate what a runaway resource
// would cost. Cloudflare says its analytics datasets are not the billing
// source, so every figure Ouroboros shows is an estimate.
//
// Sources (checked 26 Nov 2026):
//   https://developers.cloudflare.com/durable-objects/platform/pricing/
//   https://developers.cloudflare.com/d1/platform/pricing/
//   https://developers.cloudflare.com/workers/platform/pricing/
//   https://developers.cloudflare.com/queues/platform/pricing/
//
// Included monthly allowances are ignored: a loop that runs for days blows
// through them quickly, and per-resource estimates can't know how much of the
// account's allowance other resources already used.

export const PRICE = {
  // Durable Objects. Alarm invocations count as requests.
  doRequestsPerMillion: 0.15,
  // Durable Objects (SQLite backend) and D1 share these row prices.
  rowsReadPerMillion: 0.001,
  // Each setAlarm() is billed as one row written.
  rowsWrittenPerMillion: 1.0,
  // Workers Standard.
  workerRequestsPerMillion: 0.3,
  workerCpuPerMillionMs: 0.02,
  // Queues: one operation per 64 KB written, read or deleted.
  queueOpsPerMillion: 0.4
} as const;

export const PRICING_SOURCES = [
  "https://developers.cloudflare.com/durable-objects/platform/pricing/",
  "https://developers.cloudflare.com/d1/platform/pricing/",
  "https://developers.cloudflare.com/workers/platform/pricing/",
  "https://developers.cloudflare.com/queues/platform/pricing/"
];

const perMillion = (n: number, price: number) => (n / 1_000_000) * price;

export function doCost(u: {
  requests: number;
  rowsRead: number;
  rowsWritten: number;
}) {
  return (
    perMillion(u.requests, PRICE.doRequestsPerMillion) +
    perMillion(u.rowsRead, PRICE.rowsReadPerMillion) +
    perMillion(u.rowsWritten, PRICE.rowsWrittenPerMillion)
  );
}

export function d1Cost(u: { rowsRead: number; rowsWritten: number }) {
  return (
    perMillion(u.rowsRead, PRICE.rowsReadPerMillion) +
    perMillion(u.rowsWritten, PRICE.rowsWrittenPerMillion)
  );
}

// Hours left in the current UTC month, used to project a rate forward.
export function hoursLeftInMonth(now: Date) {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.max(0, (end - now.getTime()) / 3_600_000);
}

export function queueCost(u: { operations: number }) {
  return perMillion(u.operations, PRICE.queueOpsPerMillion);
}

export function workerCost(u: { requests: number; cpuTimeUs: number }) {
  return (
    perMillion(u.requests, PRICE.workerRequestsPerMillion) +
    perMillion(u.cpuTimeUs / 1000, PRICE.workerCpuPerMillionMs)
  );
}
