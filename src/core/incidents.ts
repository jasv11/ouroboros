import type { Finding } from "./types.ts";

export type KnownIncident = {
  id: string;
  key: string;
  status: string;
  lastSeen: string;
  appliedAt: string | null;
};

export type ScanPlan = {
  update: { id: string; finding: Finding }[];
  open: Finding[];
  resolved: string[];
  stillHappening: string[];
};

/** A finding seen again within this window belongs to the same incident. */
export const SAME_INCIDENT_MS = 60 * 60_000;

/** Wait this long after a fix before judging it (DO analytics lag ~9 min). */
export const VERIFY_AFTER_MS = 20 * 60_000;

/**
 * Decide what a scan's findings mean for the incidents we already have.
 * Pure, so the rules can be tested without a Durable Object.
 */
export function planScan(
  findings: Finding[],
  known: KnownIncident[],
  now: Date
): ScanPlan {
  const plan: ScanPlan = {
    update: [],
    open: [],
    resolved: [],
    stillHappening: []
  };
  const since = now.getTime() - SAME_INCIDENT_MS;

  for (const f of findings) {
    const match = known
      .filter(
        (k) =>
          k.key === f.key &&
          k.status !== "resolved" &&
          Date.parse(k.lastSeen) >= since
      )
      .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen))[0];
    if (match) plan.update.push({ id: match.id, finding: f });
    else plan.open.push(f);
  }

  const seen = new Set(findings.map((f) => f.key));
  for (const k of known) {
    if (k.status !== "applied" || !k.appliedAt) continue;
    if (now.getTime() - Date.parse(k.appliedAt) < VERIFY_AFTER_MS) continue;
    (seen.has(k.key) ? plan.stillHappening : plan.resolved).push(k.id);
  }
  return plan;
}
