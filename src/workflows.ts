import {
  AgentWorkflow,
  WorkflowRejectedError,
  type AgentWorkflowEvent,
  type AgentWorkflowStep
} from "agents/workflows";
import { explainPrompt, fallbackExplanation, MODEL } from "./core/explain.ts";
import { fixRequest } from "./core/fixes.ts";
import type { Finding } from "./core/types.ts";
import type { Monitor } from "./monitor.ts";

export type IncidentParams = { incidentId: string; finding: Finding };

/**
 * Explain an incident, then wait up to a week for someone to decide. The
 * fix itself runs in Monitor.approve(), because it needs credentials that
 * must not be stored in workflow params.
 */
export class IncidentWorkflow extends AgentWorkflow<Monitor, IncidentParams> {
  async run(
    event: AgentWorkflowEvent<IncidentParams>,
    step: AgentWorkflowStep
  ) {
    const { incidentId, finding } = event.payload;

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
    await step.do("save explanation", async () =>
      this.agent.explained(incidentId, explanation)
    );
    if (!fixRequest(finding.fix)) return { status: "needs_code_change" };

    try {
      await this.waitForApproval(step, { timeout: "7 days" });
      return { status: "approved" };
    } catch (e) {
      if (e instanceof WorkflowRejectedError) return { status: "rejected" };
      await step.do("expire", async () => this.agent.expired(incidentId));
      return { status: "expired" };
    }
  }
}
