import { Agent, callable } from "agents";
import type { Finding, Fix } from "./core/types.ts";
import type { FixRequest, FixResult } from "./core/fixes.ts";
import type { IncidentParams } from "./workflows.ts";

export type IncidentStatus =
  | "diagnosing"
  | "awaiting_approval"
  | "needs_code_change"
  | "rejected"
  | "expired"
  | FixResult["status"]
  | "resolved"
  | "still_happening";

export type Incident = {
  id: string;
  key: string;
  pattern: Finding["pattern"];
  resource: string;
  severity: Finding["severity"];
  status: IncidentStatus;
  costPerHour: number;
  projectedToMonthEnd: number;
  evidence: Finding["evidence"];
  explanation: string | null;
  fix: Fix;
  request: FixRequest | null;
  result: FixResult | null;
  workflowId: string | null;
  firstSeen: string;
  lastSeen: string;
};

export type ScanSummary = {
  at: string;
  findings: number;
  opened: number;
  error: string | null;
};

export type State = {
  incidents: Incident[];
  lastScan: ScanSummary | null;
  demoMode: boolean;
  approvalsEnabled: boolean;
  fixMode: "dry_run" | "live";
};

const MIN_SCAN_GAP_MS = 4 * 60_000;
// A finding that matches an incident seen within this window updates that
// incident instead of opening a new one, so a rejected or dry-run incident
// doesn't come back as a new one every five minutes.
const SAME_INCIDENT_MS = 60 * 60_000;

type Row = Record<string, string | number | null>;

// One instance ("default") watches the account. It holds incidents and scan
// history and is the only place approvals are accepted.
export class Monitor extends Agent<Env, State> {
  initialState: State = {
    incidents: [],
    lastScan: null,
    demoMode: true,
    approvalsEnabled: false,
    fixMode: "dry_run"
  };

  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY, key TEXT, pattern TEXT, resource TEXT, severity TEXT, status TEXT,
      cost_per_hour REAL, projected REAL, evidence TEXT, explanation TEXT, fix TEXT,
      request TEXT, result TEXT, workflow_id TEXT, first_seen TEXT, last_seen TEXT)`;
    this
      .sql`CREATE INDEX IF NOT EXISTS incidents_key ON incidents (key, last_seen)`;
    this
      .sql`CREATE TABLE IF NOT EXISTS scans (at TEXT, findings INTEGER, opened INTEGER, error TEXT)`;
    this.publish();
  }

  // ---------- scanning ----------

  // Called by the Worker's cron and by the "Scan now" button.
  async scan(): Promise<{ started: boolean; reason?: string }> {
    const [last] = this.sql<{
      at: string;
    }>`SELECT at FROM scans ORDER BY at DESC LIMIT 1`;
    if (last && Date.now() - Date.parse(last.at) < MIN_SCAN_GAP_MS) {
      return { started: false, reason: "A scan ran less than 4 minutes ago." };
    }
    // Written before the workflow starts so two triggers close together can't both start one.
    const at = new Date().toISOString();
    this.sql`INSERT INTO scans VALUES (${at}, 0, 0, NULL)`;
    try {
      await this.runWorkflow("SCAN_WORKFLOW", { at });
    } catch (e) {
      this.finishScan({
        at,
        findings: 0,
        opened: 0,
        error: `Could not start the scan: ${message(e)}`
      });
      return {
        started: false,
        reason: "The scan could not start. Try again in a few minutes."
      };
    }
    this.publish();
    return { started: true };
  }

  @callable()
  async scanNow() {
    return this.scan();
  }

  // Called by ScanWorkflow when it ends, successfully or not.
  finishScan(s: ScanSummary) {
    this
      .sql`UPDATE scans SET findings = ${s.findings}, opened = ${s.opened}, error = ${s.error}
      WHERE at = ${s.at}`;
    this
      .sql`DELETE FROM scans WHERE at < ${new Date(Date.now() - 7 * 86_400_000).toISOString()}`;
    this.publish();
  }

  // Called by ScanWorkflow. Returns the ids of incidents it opened.
  async recordFindings(findings: Finding[]): Promise<string[]> {
    const now = new Date();
    const recent = new Date(now.getTime() - SAME_INCIDENT_MS).toISOString();
    const opened: string[] = [];

    for (const f of findings) {
      const [match] = this.sql<{ id: string; status: string }>`
        SELECT id, status FROM incidents WHERE key = ${f.key} AND last_seen >= ${recent}
        ORDER BY first_seen DESC LIMIT 1`;

      // A resolved incident that comes back is a new incident.
      if (match && match.status !== "resolved") {
        this
          .sql`UPDATE incidents SET last_seen = ${now.toISOString()}, evidence = ${JSON.stringify(f.evidence)},
          cost_per_hour = ${f.costPerHour}, projected = ${f.projectedToMonthEnd}, severity = ${f.severity}
          WHERE id = ${match.id}`;
        continue;
      }

      const id = crypto.randomUUID().slice(0, 8);
      this
        .sql`INSERT INTO incidents VALUES (${id}, ${f.key}, ${f.pattern}, ${f.resource}, ${f.severity},
        'diagnosing', ${f.costPerHour}, ${f.projectedToMonthEnd}, ${JSON.stringify(f.evidence)}, NULL,
        ${JSON.stringify(f.fix)}, NULL, NULL, NULL, ${now.toISOString()}, ${now.toISOString()})`;
      const params: IncidentParams = { incidentId: id, finding: f };
      const workflowId = await this.runWorkflow("INCIDENT_WORKFLOW", params);
      this
        .sql`UPDATE incidents SET workflow_id = ${workflowId} WHERE id = ${id}`;
      opened.push(id);
    }
    this.publish();
    return opened;
  }

  // Called by IncidentWorkflow as it moves through its steps.
  updateIncident(
    id: string,
    u: {
      status: IncidentStatus;
      explanation?: string;
      fix?: Fix;
      request?: FixRequest | null;
      result?: FixResult;
    }
  ) {
    this.sql`UPDATE incidents SET status = ${u.status},
      explanation = COALESCE(${u.explanation ?? null}, explanation),
      fix = COALESCE(${u.fix ? JSON.stringify(u.fix) : null}, fix),
      request = COALESCE(${u.request ? JSON.stringify(u.request) : null}, request),
      result = COALESCE(${u.result ? JSON.stringify(u.result) : null}, result)
      WHERE id = ${id}`;
    this.publish();
  }

  // ---------- approval ----------

  @callable()
  async approve(id: string, adminKey: string) {
    const inc = this.checkApproval(id, adminKey);
    await this.approveWorkflow(inc.workflowId!, {
      reason: "Approved in the UI"
    });
    return { ok: true };
  }

  @callable()
  async reject(id: string, adminKey: string) {
    const inc = this.checkApproval(id, adminKey);
    await this.rejectWorkflow(inc.workflowId!, {
      reason: "Rejected in the UI"
    });
    this.updateIncident(id, { status: "rejected" });
    return { ok: true };
  }

  private checkApproval(id: string, adminKey: string) {
    // With no ADMIN_KEY set, nobody can approve anything.
    if (
      !this.env.ADMIN_KEY ||
      !safeEqual(String(adminKey ?? ""), this.env.ADMIN_KEY)
    ) {
      throw new Error("Wrong admin key.");
    }
    const inc = this.incidents().find((i) => i.id === id);
    if (!inc?.workflowId) throw new Error("Incident not found.");
    if (inc.status !== "awaiting_approval")
      throw new Error("This incident is no longer waiting for approval.");
    return inc;
  }

  // ---------- read side ----------

  incidents(): Incident[] {
    return this
      .sql<Row>`SELECT * FROM incidents ORDER BY first_seen DESC LIMIT 50`.map(
      toIncident
    );
  }

  // What the chat agent is allowed to know.
  chatContext() {
    return {
      incidents: this.incidents()
        .slice(0, 20)
        .map((i) => ({
          id: i.id,
          resource: i.resource,
          pattern: i.pattern,
          status: i.status,
          firstSeen: i.firstSeen,
          lastSeen: i.lastSeen,
          estimatedCostPerHourUSD: i.costPerHour,
          estimatedCostToMonthEndUSD: i.projectedToMonthEnd,
          evidence: i.evidence,
          proposedFix: i.request?.summary ?? i.fix.note
        })),
      recentScans: this
        .sql<ScanSummary>`SELECT * FROM scans ORDER BY at DESC LIMIT 5`
    };
  }

  private publish() {
    const [last] = this
      .sql<ScanSummary>`SELECT * FROM scans ORDER BY at DESC LIMIT 1`;
    this.setState({
      incidents: this.incidents(),
      lastScan: last ?? null,
      demoMode: String(this.env.DEMO_MODE) !== "false",
      approvalsEnabled: Boolean(this.env.ADMIN_KEY),
      fixMode: this.env.FIX_API_TOKEN ? "live" : "dry_run"
    });
  }
}

function toIncident(r: Row): Incident {
  return {
    id: String(r.id),
    key: String(r.key),
    pattern: r.pattern as Incident["pattern"],
    resource: String(r.resource),
    severity: r.severity as Incident["severity"],
    status: r.status as IncidentStatus,
    costPerHour: Number(r.cost_per_hour),
    projectedToMonthEnd: Number(r.projected),
    evidence: parse(r.evidence) ?? {},
    explanation: r.explanation === null ? null : String(r.explanation),
    fix: parse(r.fix) ?? { kind: "none", note: "" },
    request: parse(r.request),
    result: parse(r.result),
    workflowId: r.workflow_id === null ? null : String(r.workflow_id),
    firstSeen: String(r.first_seen),
    lastSeen: String(r.last_seen)
  };
}

function parse<T>(v: unknown): T | null {
  if (typeof v !== "string") return null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const message = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
