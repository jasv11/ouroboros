import { useState } from "react";
import { Badge, Button, Surface, Text } from "@cloudflare/kumo";
import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react";
import { Streamdown } from "streamdown";
import type { Incident, IncidentStatus } from "../monitor";
import { ago, money } from "./lib";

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
      className={`rounded-xl p-4 ring ${waiting ? "ring-2 ring-kumo-warning" : "ring-kumo-line"}`}
    >
      <button
        className="w-full text-left"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Text size="xs" variant="secondary">
              {PATTERN[inc.pattern]} · since {ago(inc.firstSeen)}
            </Text>
            <div className="font-semibold text-kumo-default truncate">
              {inc.resource}
            </div>
          </div>
          <Badge
            variant={inc.severity === "high" ? "destructive" : "secondary"}
          >
            {inc.severity}
          </Badge>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-kumo-default">
          <span>
            ~<b>{money(inc.costPerHour)}</b> per hour
          </span>
          <span>
            ~<b>{money(inc.projectedToMonthEnd)}</b> by month end at this rate
          </span>
        </div>
        <Text size="xs" variant="secondary">
          {STATUS[inc.status] ?? inc.status} · last seen {ago(inc.lastSeen)}
        </Text>
      </button>

      {open && (
        <div className="mt-3 space-y-3 border-t border-kumo-line pt-3">
          {inc.explanation ? (
            <div className="text-sm text-kumo-default">
              <Streamdown>{inc.explanation}</Streamdown>
            </div>
          ) : (
            <Text size="sm" variant="secondary">
              Writing the explanation...
            </Text>
          )}

          <details>
            <summary className="cursor-pointer text-xs text-kumo-subtle">
              Evidence from Cloudflare analytics
            </summary>
            <table className="mt-1 text-xs font-mono">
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
              <Text size="xs" variant="secondary" bold>
                Proposed fix
              </Text>
              <div className="text-sm text-kumo-default">
                {inc.request.summary}
              </div>
              <pre className="mt-1 text-xs font-mono whitespace-pre-wrap break-all text-kumo-subtle">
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
              <Button
                variant="primary"
                size="sm"
                disabled={busy || !canDecide}
                icon={<CheckCircleIcon size={14} />}
                onClick={() => decide(true)}
              >
                Approve fix
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || !canDecide}
                icon={<XCircleIcon size={14} />}
                onClick={() => decide(false)}
              >
                Reject
              </Button>
            </div>
          )}
        </div>
      )}
    </Surface>
  );
}
