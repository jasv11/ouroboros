import { Agent, callable } from "agents";
import { accountsForToken, type CfAuth } from "./core/cloudflare.ts";
import { collect } from "./core/collect.ts";
import { detect } from "./core/detect.ts";
import { applyFix, fixRequest, prepareFix } from "./core/fixes.ts";
import type { FixRequest, FixResult } from "./core/fixes.ts";
import { monitorName, OWN_MONITOR } from "./core/ids.ts";
import { planScan, type KnownIncident } from "./core/incidents.ts";
import {
  DEFAULT_THRESHOLDS,
  DEMO_THRESHOLDS,
  type Finding,
  type Fix
} from "./core/types.ts";
import type { IncidentParams } from "./workflows.ts";

export type IncidentStatus =
  | "diagnosing"
  | "awaiting_approval"
  | "needs_code_change"
  | "applying"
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
  account: { name: string } | null;
  /** "own": the deployment's account, approvals need ADMIN_KEY. */
  mode: "own" | "connected";
  demo: boolean;
  approvalsEnabled: boolean;
  liveFixes: boolean;
};

/** What the browser sends to prove it may act on this monitor. */
export type Credentials = {
  adminKey?: string;
  token?: string;
  writeToken?: string;
};

const MIN_SCAN_GAP_MS = 4 * 60_000;

type Row = Record<string, string | number | null>;

/**
 * One per watched account. The deployment's own account uses the name
 * "default" and the token in its secrets; a connected account's monitor is
 * named by `monitorName()` and only ever sees its token for one call.
 */
export class Monitor extends Agent<Env, State> {
  initialState: State = {
    incidents: [],
    lastScan: null,
    account: null,
    mode: "own",
    demo: false,
    approvalsEnabled: false,
    liveFixes: false
  };

  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY, key TEXT, pattern TEXT, resource TEXT, severity TEXT,
      status TEXT, cost_per_hour REAL, projected REAL, evidence TEXT,
      explanation TEXT, fix TEXT, request TEXT, result TEXT, workflow_id TEXT,
      first_seen TEXT, last_seen TEXT, applied_at TEXT)`;
    // Added after the first deploy; older tables lack it.
    try {
      this.sql`ALTER TABLE incidents ADD COLUMN applied_at TEXT`;
    } catch {
      // already there
    }
    this
      .sql`CREATE INDEX IF NOT EXISTS incidents_key ON incidents (key, last_seen)`;
    this.sql`CREATE TABLE IF NOT EXISTS scans (
      at TEXT, findings INTEGER, opened INTEGER, error TEXT)`;
    // Without these, every "latest scan" lookup read the whole table: about
    // 5M rows a day once a week of 5-minute scans had piled up.
    this.sql`CREATE INDEX IF NOT EXISTS scans_at ON scans (at)`;
    this
      .sql`CREATE INDEX IF NOT EXISTS incidents_last_seen ON incidents (last_seen)`;
    this
      .sql`CREATE INDEX IF NOT EXISTS incidents_first_seen ON incidents (first_seen)`;
    this.sql`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`;
    this.publish();
  }

  private get own() {
    return this.name === OWN_MONITOR;
  }

  /** Cron entry point for the deployment's own account. */
  async scheduledScan() {
    if (!this.own) return;
    return this.scan(this.ownAuth());
  }

  @callable()
  async scanNow(creds: Credentials = {}) {
    const auth = this.own ? this.ownAuth() : await this.verify(creds.token);
    return this.scan(auth);
  }

  private async scan(auth: CfAuth) {
    const [last] = this.sql<{ at: string }>`
      SELECT at FROM scans ORDER BY at DESC LIMIT 1`;
    if (last && Date.now() - Date.parse(last.at) < MIN_SCAN_GAP_MS) {
      return { started: false, reason: "Scanned less than 4 minutes ago." };
    }
    const at = new Date().toISOString();
    this.sql`INSERT INTO scans VALUES (${at}, 0, 0, NULL)`;
    this.publish();

    try {
      const demo = this.own && String(this.env.DEMO_MODE) !== "false";
      const snap = await collect(auth, { windowMinutes: demo ? 30 : 60 });
      const findings = detect(
        snap,
        demo ? DEMO_THRESHOLDS : DEFAULT_THRESHOLDS
      );
      const opened = await this.record(findings, auth);
      this.finishScan({ at, findings: findings.length, opened, error: null });
      return { started: true };
    } catch (e) {
      const error = message(e).slice(0, 300);
      this.finishScan({ at, findings: 0, opened: 0, error });
      return { started: false, reason: `Scan failed: ${error}` };
    }
  }

  private async record(findings: Finding[], auth: CfAuth) {
    const now = new Date();
    const known = this.sql<KnownIncident>`
      SELECT id, key, status, last_seen AS lastSeen, applied_at AS appliedAt
      FROM incidents ORDER BY last_seen DESC LIMIT 200`;
    const plan = planScan(findings, known, now);
    const ts = now.toISOString();

    for (const { id, finding: f } of plan.update) {
      this.sql`UPDATE incidents SET last_seen = ${ts},
        evidence = ${JSON.stringify(f.evidence)}, cost_per_hour = ${f.costPerHour},
        projected = ${f.projectedToMonthEnd}, severity = ${f.severity}
        WHERE id = ${id}`;
    }
    for (const id of plan.resolved) this.setStatus(id, "resolved");
    for (const id of plan.stillHappening) this.setStatus(id, "still_happening");

    for (const f of plan.open) {
      const fix = await prepareFix(auth, f.fix).catch(() => f.fix);
      const id = crypto.randomUUID().slice(0, 8);
      this.sql`INSERT INTO incidents VALUES (${id}, ${f.key}, ${f.pattern},
        ${f.resource}, ${f.severity}, 'diagnosing', ${f.costPerHour},
        ${f.projectedToMonthEnd}, ${JSON.stringify(f.evidence)}, NULL,
        ${JSON.stringify(fix)}, ${json(fixRequest(fix))}, NULL, NULL,
        ${ts}, ${ts}, NULL)`;
      const params: IncidentParams = {
        incidentId: id,
        finding: { ...f, fix }
      };
      const workflowId = await this.runWorkflow("INCIDENT_WORKFLOW", params);
      this
        .sql`UPDATE incidents SET workflow_id = ${workflowId} WHERE id = ${id}`;
    }
    return plan.open.length;
  }

  private finishScan(s: ScanSummary) {
    this.sql`UPDATE scans SET findings = ${s.findings}, opened = ${s.opened},
      error = ${s.error} WHERE at = ${s.at}`;
    // Only the last few scans are ever shown or sent to the model.
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    this.sql`DELETE FROM scans WHERE at < ${dayAgo}`;
    this.publish();
  }

  explained(id: string, explanation: string) {
    const [row] = this.sql<{ request: string | null }>`
      SELECT request FROM incidents WHERE id = ${id}`;
    if (!row) return;
    const status = row.request ? "awaiting_approval" : "needs_code_change";
    this.sql`UPDATE incidents SET explanation = ${explanation},
      status = ${status} WHERE id = ${id} AND status = 'diagnosing'`;
    this.publish();
  }

  expired(id: string) {
    this.sql`UPDATE incidents SET status = 'expired'
      WHERE id = ${id} AND status = 'awaiting_approval'`;
    this.publish();
  }

  @callable()
  async approve(id: string, creds: Credentials) {
    const writeAuth = await this.authorize(creds);
    const inc = this.waitingIncident(id);
    // Claimed before any await, so a double click can't apply it twice.
    this.setStatus(id, "applying");

    const result = await applyFix(inc.fix, writeAuth);
    const appliedAt =
      result.status === "applied" ? new Date().toISOString() : null;
    this.sql`UPDATE incidents SET status = ${result.status},
      result = ${JSON.stringify(result)}, applied_at = ${appliedAt}
      WHERE id = ${id}`;
    this.publish();
    await this.approveWorkflow(inc.workflowId, {}).catch(() => {});
    return result;
  }

  @callable()
  async reject(id: string, creds: Credentials) {
    await this.authorize(creds);
    const inc = this.waitingIncident(id);
    this.setStatus(id, "rejected");
    await this.rejectWorkflow(inc.workflowId, {}).catch(() => {});
    return { ok: true };
  }

  /** Deletes everything this monitor holds. Connected accounts only. */
  @callable()
  async disconnect(creds: Credentials) {
    if (this.own)
      throw new Error("This deployment's own account can't be disconnected.");
    await this.verify(creds.token);
    this.sql`DELETE FROM incidents`;
    this.sql`DELETE FROM scans`;
    this.sql`DELETE FROM meta`;
    this.publish();
    // destroy() closes this connection, so let the reply go out first.
    setTimeout(() => void this.destroy(), 1_000);
    return { ok: true };
  }

  /**
   * Checks who is asking and returns the write credentials for a fix, or
   * null for a dry run.
   */
  private async authorize(creds: Credentials): Promise<CfAuth | null> {
    if (this.own) {
      if (
        !this.env.ADMIN_KEY ||
        !safeEqual(creds.adminKey ?? "", this.env.ADMIN_KEY)
      ) {
        throw new Error("Wrong admin key.");
      }
      const token = this.env.FIX_API_TOKEN;
      return token ? { accountId: this.env.CF_ACCOUNT_ID, token } : null;
    }
    const { accountId } = await this.verify(creds.token);
    return creds.writeToken ? { accountId, token: creds.writeToken } : null;
  }

  /** Proves the token belongs to the account this monitor watches. */
  private async verify(token: string | undefined): Promise<CfAuth> {
    const secret = this.env.MONITOR_SECRET;
    if (!token || !secret) throw new Error("A read-only token is needed.");
    for (const account of await accountsForToken(token)) {
      if ((await monitorName(secret, account.id)) === this.name) {
        this
          .sql`INSERT OR REPLACE INTO meta VALUES ('account_name', ${account.name})`;
        return { accountId: account.id, token };
      }
    }
    throw new Error("This token is for a different account.");
  }

  private ownAuth(): CfAuth {
    return { accountId: this.env.CF_ACCOUNT_ID, token: this.env.CF_API_TOKEN };
  }

  private waitingIncident(id: string) {
    const [row] = this.sql<Row>`SELECT * FROM incidents WHERE id = ${id}`;
    if (!row) throw new Error("Incident not found.");
    if (row.status !== "awaiting_approval" || !row.workflow_id) {
      throw new Error("This incident isn't waiting for approval.");
    }
    return { fix: toIncident(row).fix, workflowId: String(row.workflow_id) };
  }

  private setStatus(id: string, status: IncidentStatus) {
    this.sql`UPDATE incidents SET status = ${status} WHERE id = ${id}`;
    this.publish();
  }

  /** The part of the state the chat agent may see. */
  chatContext() {
    return {
      incidents: this.incidents()
        .slice(0, 20)
        .map((i) => ({
          resource: i.resource,
          pattern: i.pattern,
          status: i.status,
          firstSeen: i.firstSeen,
          lastSeen: i.lastSeen,
          estimatedCostPerHourUSD: roughly(i.costPerHour),
          estimatedCostToMonthEndUSD: roughly(i.projectedToMonthEnd),
          evidence: i.evidence,
          proposedFix: i.request?.summary ?? i.fix.note
        })),
      recentScans: this.sql<ScanSummary>`
        SELECT * FROM scans ORDER BY at DESC LIMIT 5`
    };
  }

  private incidents(): Incident[] {
    return this.sql<Row>`
      SELECT * FROM incidents ORDER BY first_seen DESC LIMIT 50`.map(
      toIncident
    );
  }

  private publish() {
    const [last] = this.sql<ScanSummary>`
      SELECT * FROM scans ORDER BY at DESC LIMIT 1`;
    const [name] = this.sql<{ v: string }>`
      SELECT v FROM meta WHERE k = 'account_name'`;
    this.setState({
      incidents: this.incidents(),
      lastScan: last ?? null,
      account: name ? { name: name.v } : null,
      mode: this.own ? "own" : "connected",
      demo: this.own && String(this.env.DEMO_MODE) !== "false",
      approvalsEnabled: this.own ? Boolean(this.env.ADMIN_KEY) : true,
      liveFixes: this.own ? Boolean(this.env.FIX_API_TOKEN) : true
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
    firstSeen: String(r.first_seen),
    lastSeen: String(r.last_seen)
  };
}

const json = (v: unknown) => (v == null ? null : JSON.stringify(v));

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

/** Two significant figures: these are estimates, and the model quotes them. */
const roughly = (n: number) =>
  Number.isFinite(n) ? Number(n.toPrecision(2)) : n;
