import { useState } from "react";
import { Badge, Surface, Text } from "@cloudflare/kumo";
import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react";
import { Streamdown } from "streamdown";
import type { Incident, IncidentStatus } from "../monitor";
import { ago, money } from "./lib";
import { primaryButton, secondaryButton } from "./parts";

const STATUS: Record<IncidentStatus, string> = {
  diagnosing: "Writing explanation",
  awaiting_approval: "Waiting for approval",
  needs_code_change: "Needs a code change",
  applying: "Applying fix",
  rejected: "Rejected, nothing changed",
  expired: "Not decided within 7 days, nothing changed",
  dry_run: "Approved as a dry run, nothing changed",
  applied: "Fix applied, checking it worked",
  failed: "Fix failed",
  not_possible: "No automatic fix",
  resolved: "Resolved",
  still_happening: "Still happening after the fix"
};

const PATTERN: Record<Incident["pattern"], string> = {
  do_alarm_loop: "Durable Object alarm loop",
  d1_full_scan: "D1 full-table scan",
  queue_loop: "Queue feedback loop",
  worker_self_fetch: "Worker calling itself"
};

type Props = {
  incident: Incident;
  canDecide: boolean;
  onDecide: (id: string, approve: boolean) => Promise<void>;
};

export function IncidentCard({ incident: inc, canDecide, onDecide }: Props) {
  const waiting = inc.status === "awaiting_approval";
  const [open, setOpen] = useState(waiting);
  const [busy, setBusy] = useState(false);

  async function decide(approve: boolean) {
    setBusy(true);
    try {
      await onDecide(inc.id, approve);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Surface
      className={`rounded-md p-4 ring-1 ring-kumo-line ${waiting ? "border-l-2 border-l-accent" : ""}`}
    >
      <button
        className="w-full text-left"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-xs uppercase tracking-wider text-accent">
              {PATTERN[inc.pattern]}
              <span className="text-kumo-subtle normal-case tracking-normal">
                {" "}
                · since {ago(inc.firstSeen)}
              </span>
            </div>
            <div className="mt-1 font-semibold text-kumo-default">
              {inc.resource}
            </div>
          </div>
          <Badge
            variant={inc.severity === "high" ? "destructive" : "secondary"}
          >
            {inc.severity}
          </Badge>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Stat value={money(inc.costPerHour)} label="per hour (est.)" />
          <Stat
            value={money(inc.projectedToMonthEnd)}
            label="by month end at this rate"
          />
        </div>
        <div className="mt-2 font-mono text-xs text-kumo-subtle">
          {STATUS[inc.status] ?? inc.status} · last seen {ago(inc.lastSeen)}
        </div>
      </button>

      {open && (
        <div className="mt-4 space-y-4 border-t border-dashed border-kumo-line pt-4">
          {inc.explanation ? (
            <div className="explain text-sm text-kumo-default">
              <Streamdown>{inc.explanation}</Streamdown>
            </div>
          ) : (
            <Text size="sm" variant="secondary">
              Writing the explanation...
            </Text>
          )}

          <details>
            <summary className="cursor-pointer font-mono text-xs uppercase tracking-wider text-kumo-subtle hover:text-kumo-default">
              Evidence from Cloudflare analytics
            </summary>
            <table className="mt-2 text-xs font-mono">
              <tbody>
                {Object.entries(inc.evidence).map(([k, v]) => (
                  <tr key={k}>
                    <td className="pr-3 text-kumo-subtle align-top">{k}</td>
                    <td className="text-kumo-default break-all">{String(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>

          {inc.request ? (
            <div>
              <div className="font-mono text-xs uppercase tracking-wider text-kumo-subtle">
                Proposed fix
              </div>
              <div className="mt-1 text-sm text-kumo-default">
                {inc.request.summary}
              </div>
              <pre className="mt-2 rounded-md bg-kumo-recessed p-3 text-xs font-mono whitespace-pre-wrap break-all text-kumo-subtle">
                {`${inc.request.method} /accounts/:account_id${inc.request.path}\n${inc.request.body}`}
              </pre>
            </div>
          ) : (
            inc.fix.note && (
              <Text size="sm" variant="secondary">
                {inc.fix.note}
              </Text>
            )
          )}

          {(inc.result?.reason || inc.result?.error) && (
            <Text size="sm" variant="secondary">
              {inc.result.reason ?? inc.result.error}
            </Text>
          )}

          {waiting && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={primaryButton}
                disabled={busy || !canDecide}
                onClick={() => decide(true)}
              >
                <CheckCircleIcon size={14} /> Approve fix
              </button>
              <button
                className={secondaryButton}
                disabled={busy || !canDecide}
                onClick={() => decide(false)}
              >
                <XCircleIcon size={14} /> Reject
              </button>
            </div>
          )}
        </div>
      )}
    </Surface>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-md bg-kumo-recessed px-3 py-2">
      <div className="font-semibold tabular-nums text-kumo-default">
        ~{value}
      </div>
      <div className="font-mono text-xs text-kumo-subtle">{label}</div>
    </div>
  );
}
