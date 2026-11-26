import {
  AgentWorkflow,
  WorkflowRejectedError,
  type AgentWorkflowEvent,
  type AgentWorkflowStep
} from "agents/workflows";
import { collect } from "./core/collect.ts";
import { detect } from "./core/detect.ts";
import { explainPrompt, fallbackExplanation, MODEL } from "./core/explain.ts";
import { applyFix, fixRequest, prepareFix } from "./core/fixes.ts";
import {
  DEFAULT_THRESHOLDS,
  DEMO_THRESHOLDS,
  type Finding
} from "./core/types.ts";
import { message, type Monitor } from "./monitor.ts";

const isDemo = (env: Env) => String(env.DEMO_MODE) !== "false";
const thresholds = (env: Env) =>
  isDemo(env) ? DEMO_THRESHOLDS : DEFAULT_THRESHOLDS;
const readAuth = (env: Env) => ({
  accountId: env.CF_ACCOUNT_ID,
  token: env.CF_API_TOKEN
});

export type ScanParams = { at: string };

// collect -> detect -> record. Each step's result is saved, so a retry after
// a failed API call doesn't repeat the steps that worked.
export class ScanWorkflow extends AgentWorkflow<Monitor, ScanParams> {
  async run(event: AgentWorkflowEvent<ScanParams>, step: AgentWorkflowStep) {
    const { at } = event.payload;
    try {
      const findings = await step.do(
        "collect and detect",
        { retries: { limit: 3, delay: "20 seconds", backoff: "exponential" } },
        async () => {
          const snap = await collect(readAuth(this.env), {
            windowMinutes: isDemo(this.env) ? 30 : 60
          });
          return detect(snap, thresholds(this.env));
        }
      );
      const opened = await step.do("record findings", async () =>
        this.agent.recordFindings(findings)
      );
      await step.do("finish", async () =>
        this.agent.finishScan({
          at,
          findings: findings.length,
          opened: opened.length,
          error: null
        })
      );
      return { findings: findings.length, opened: opened.length };
    } catch (e) {
      await step.do("record failure", async () =>
        this.agent.finishScan({
          at,
          findings: 0,
          opened: 0,
          error: message(e).slice(0, 300)
        })
      );
      throw e;
    }
  }
}

export type IncidentParams = { incidentId: string; finding: Finding };

// prepare -> explain -> wait for approval -> apply -> check. Nothing in the
// account changes unless the user approves, and even then only with a
// write token (otherwise it's a dry run).
export class IncidentWorkflow extends AgentWorkflow<Monitor, IncidentParams> {
  async run(
    event: AgentWorkflowEvent<IncidentParams>,
    step: AgentWorkflowStep
  ) {
    const { incidentId } = event.payload;

    const fix = await step.do("prepare fix", async () => {
      try {
        return await prepareFix(readAuth(this.env), event.payload.finding.fix);
      } catch {
        return event.payload.finding.fix;
      }
    });
    const finding: Finding = { ...event.payload.finding, fix };

    const explanation = await step.do("explain", async () => {
      try {
        const out = (await this.env.AI.run(MODEL, {
          messages: explainPrompt(finding),
          max_tokens: 400,
          temperature: 0.2
        })) as { response?: string };
        return out.response?.trim() || fallbackExplanation(finding);
      } catch {
        return fallbackExplanation(finding);
      }
    });

    const request = fixRequest(fix);
    await step.do("ask for approval", async () =>
      this.agent.updateIncident(incidentId, {
        status: request ? "awaiting_approval" : "needs_code_change",
        explanation,
        fix,
        request
      })
    );
    if (!request) return { status: "needs_code_change" };

    try {
      await this.waitForApproval(step, { timeout: "7 days" });
    } catch (e) {
      const status =
        e instanceof WorkflowRejectedError ? "rejected" : "expired";
      await step.do("record decision", async () =>
        this.agent.updateIncident(incidentId, { status })
      );
      return { status };
    }

    const result = await step.do("apply fix", async () => {
      const token = this.env.FIX_API_TOKEN;
      return applyFix(
        fix,
        token ? { accountId: this.env.CF_ACCOUNT_ID, token } : null
      );
    });
    await step.do("record result", async () =>
      this.agent.updateIncident(incidentId, { status: result.status, result })
    );
    if (result.status !== "applied") return { status: result.status };

    // Durable Object data can take ~9 minutes to show up, and the collector
    // skips the newest 10, so wait before checking.
    await step.sleep("wait for fresh data", "20 minutes");
    const stillThere = await step.do("check it stopped", async () => {
      const snap = await collect(readAuth(this.env), { windowMinutes: 10 });
      return detect(snap, thresholds(this.env)).some(
        (f) => f.key === finding.key
      );
    });
    const status = stillThere ? "still_happening" : "resolved";
    await step.do("record check", async () =>
      this.agent.updateIncident(incidentId, { status })
    );
    return { status };
  }
}
