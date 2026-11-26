import { useState } from "react";
import { Badge } from "@cloudflare/kumo";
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

const CLOSED: IncidentStatus[] = [
  "rejected",
  "expired",
  "dry_run",
  "applied",
  "resolved"
];

/** Still needs someone to look at it. */
export const isOpen = (i: Incident) => !CLOSED.includes(i.status);

const PATTERN: Record<Incident["pattern"], string> = {
  do_alarm_loop: "Alarm loop",
  d1_full_scan: "Full-table scan",
  queue_loop: "Queue loop",
  worker_self_fetch: "Calls itself"
};

export function IncidentRow({
  incident: inc,
  selected,
  onSelect
}: {
  incident: Incident;
  selected: boolean;
  onSelect: () => void;
}) {
  const open = isOpen(inc);
  return (
    <li>
      <button
        onClick={onSelect}
        aria-current={selected}
        aria-label={`${PATTERN[inc.pattern]}: ${inc.resource}`}
        className={`w-full text-left px-4 py-3 flex items-start gap-3 border-l-2 ${
          selected
            ? "border-l-accent bg-kumo-recessed"
            : "border-l-transparent hover:bg-kumo-recessed"
        }`}
      >
        <span
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-[1px] ${open ? "bg-accent" : "bg-kumo-line"}`}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-xs uppercase tracking-wider text-kumo-subtle">
            {PATTERN[inc.pattern]}
          </span>
          <span
            className={`block text-sm font-medium truncate ${open ? "text-kumo-default" : "text-kumo-subtle"}`}
          >
            {inc.resource}
          </span>
          <span className="block font-mono text-xs text-kumo-subtle">
            {STATUS[inc.status] ?? inc.status}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-semibold tabular-nums">
            ~{money(inc.costPerHour)}
          </span>
          <span className="block font-mono text-xs text-kumo-subtle">
            per hour
          </span>
        </span>
      </button>
    </li>
  );
}

type DetailProps = {
  incident: Incident;
  canDecide: boolean;
  onDecide: (id: string, approve: boolean) => Promise<void>;
  credential: React.ReactNode;
};

export function IncidentDetail({
  incident: inc,
  canDecide,
  onDecide,
  credential
}: DetailProps) {
  const waiting = inc.status === "awaiting_approval";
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
    <article className="rounded-md ring-1 ring-kumo-line bg-kumo-base">
      <header className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-xs uppercase tracking-wider text-accent">
              {PATTERN[inc.pattern]}
            </div>
            <h2 className="mt-1 text-lg font-semibold leading-snug">
              {inc.resource}
            </h2>
            <div className="mt-1 font-mono text-xs text-kumo-subtle">
              {STATUS[inc.status] ?? inc.status} · first seen{" "}
              {ago(inc.firstSeen)} · last seen {ago(inc.lastSeen)}
            </div>
          </div>
          <Badge
            variant={inc.severity === "high" ? "destructive" : "secondary"}
          >
            {inc.severity}
          </Badge>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Stat value={money(inc.costPerHour)} label="per hour (est.)" />
          <Stat
            value={money(inc.projectedToMonthEnd)}
            label="by month end at this rate"
          />
        </div>
      </header>

      <Section>
        {inc.explanation ? (
          <div className="explain text-sm">
            <Streamdown>{inc.explanation}</Streamdown>
          </div>
        ) : (
          <p className="text-sm text-kumo-subtle">Writing the explanation...</p>
        )}
      </Section>

      <Section title="Evidence from Cloudflare analytics">
        <table className="w-full text-xs font-mono">
          <tbody>
            {Object.entries(inc.evidence).map(([k, v]) => (
              <tr key={k} className="align-top">
                <td className="py-0.5 pr-4 text-kumo-subtle whitespace-nowrap">
                  {k}
                </td>
                <td className="py-0.5 break-all">{String(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Proposed fix">
        {inc.request ? (
          <>
            <p className="text-sm">{inc.request.summary}</p>
            <pre className="mt-2 rounded-md bg-kumo-recessed p-3 text-xs font-mono whitespace-pre-wrap break-all text-kumo-subtle">
              {`${inc.request.method} /accounts/:account_id${inc.request.path}\n${inc.request.body}`}
            </pre>
          </>
        ) : (
          <p className="text-sm text-kumo-subtle">{inc.fix.note}</p>
        )}
        {(inc.result?.reason || inc.result?.error) && (
          <p className="mt-2 text-sm text-kumo-subtle">
            {inc.result.reason ?? inc.result.error}
          </p>
        )}
        {waiting && (
          <div className="mt-4 space-y-2">
            {credential}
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
          </div>
        )}
      </Section>
    </article>
  );
}

function Section({
  title,
  children
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-dashed border-kumo-line p-5">
      {title && (
        <h3 className="mb-2 font-mono text-xs uppercase tracking-wider text-kumo-subtle">
          {title}
        </h3>
      )}
      {children}
    </section>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-md bg-kumo-recessed px-3 py-2">
      <div className="font-semibold tabular-nums">~{value}</div>
      <div className="font-mono text-xs text-kumo-subtle">{label}</div>
    </div>
  );
}
