import { useCallback, useEffect, useState } from "react";
import { useAgent } from "agents/react";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import type { Credentials, Incident, Monitor, State } from "../monitor";
import { IncidentDetail, IncidentRow, isOpen } from "./IncidentCard";
import {
  ago,
  errorText,
  money,
  OWN,
  prefs,
  tokens,
  type Workspace
} from "./lib";
import { Label, secondaryButton } from "./parts";

const AUTO_SCAN_MS = 5 * 60_000;

export function Incidents({ workspace }: { workspace: Workspace }) {
  const [state, setState] = useState<State | null>(null);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [adminKey, setAdminKey] = useState(
    () => prefs.get("ouroboros-admin-key") ?? ""
  );
  const [writeToken, setWriteToken] = useState("");

  const monitor = useAgent<Monitor, State>({
    agent: "Monitor",
    name: workspace.monitor,
    onStateUpdate: useCallback((s: State) => setState(s), []),
    onOpen: useCallback(() => setConnected(true), []),
    onClose: useCallback(() => setConnected(false), [])
  });

  const own = workspace.monitor === OWN.monitor;
  const token = own ? null : tokens.get(workspace.monitor);

  const scan = useCallback(
    async (quiet = false) => {
      try {
        const r = await monitor.stub.scanNow(token ? { token } : {});
        if (!quiet) setNotice(r.started ? "Scanning..." : (r.reason ?? null));
      } catch (e) {
        if (!quiet) setNotice(errorText(e));
      }
    },
    [monitor, token]
  );

  // A connected account has no server-side schedule: its token lives only in
  // this browser, so scans run while the page is open.
  useEffect(() => {
    if (!connected || own || !token) return;
    scan(true);
    const t = setInterval(() => scan(true), AUTO_SCAN_MS);
    return () => clearInterval(t);
  }, [connected, own, token, scan]);

  async function decide(id: string, approve: boolean) {
    const creds: Credentials = own
      ? { adminKey }
      : { token: token ?? undefined, writeToken: writeToken || undefined };
    try {
      if (approve) {
        const r = await monitor.stub.approve(id, creds);
        setNotice(
          r.status === "applied"
            ? "Fix applied. Ouroboros checks it worked in about 20 minutes."
            : (r.reason ?? r.error ?? null)
        );
      } else {
        await monitor.stub.reject(id, creds);
        setNotice("Rejected. Nothing was changed.");
      }
      if (own) prefs.set("ouroboros-admin-key", adminKey);
      setWriteToken("");
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  const incidents = state?.incidents ?? [];
  const open = incidents.filter(isOpen);
  const current =
    incidents.find((i) => i.id === selected) ?? open[0] ?? incidents[0];
  const last = state?.lastScan;
  const canDecide = own
    ? Boolean(state?.approvalsEnabled && adminKey)
    : Boolean(token);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-5">
      <Summary
        open={open}
        lastScan={last?.at ?? null}
        scanError={last?.error ?? null}
        connected={connected}
        everyFive={own ? "every 5 minutes" : "every 5 minutes while open"}
        onScan={() => scan()}
        canScan={own || Boolean(token)}
      />

      {!own && !token && (
        <p className="text-sm text-kumo-subtle">
          This tab doesn't have the token for this account. Connect it again to
          scan.
        </p>
      )}
      {notice && (
        <div className="text-sm text-kumo-default">
          {notice}{" "}
          <button
            className="text-xs underline text-kumo-subtle"
            onClick={() => setNotice(null)}
          >
            dismiss
          </button>
        </div>
      )}

      {incidents.length === 0 ? (
        <Empty scanned={Boolean(last)} />
      ) : (
        <div className="flex-1 min-h-0 grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section className="min-h-0 flex flex-col">
            <Label>Incidents</Label>
            <ul className="mt-3 min-h-0 overflow-y-auto rounded-md ring-1 ring-kumo-line divide-y divide-dashed divide-kumo-line bg-kumo-base">
              {incidents.map((inc) => (
                <IncidentRow
                  key={inc.id}
                  incident={inc}
                  selected={inc.id === current?.id}
                  onSelect={() => setSelected(inc.id)}
                />
              ))}
            </ul>
          </section>
          {current && (
            <section className="min-h-0 overflow-y-auto pb-16">
              <IncidentDetail
                key={current.id}
                incident={current}
                canDecide={canDecide}
                onDecide={decide}
                credential={
                  own ? (
                    state?.approvalsEnabled ? (
                      <Secret
                        placeholder="Admin key, to approve or reject"
                        value={adminKey}
                        onChange={setAdminKey}
                      />
                    ) : null
                  ) : (
                    <Secret
                      placeholder="Write token (optional). Without it, approving is a dry run."
                      value={writeToken}
                      onChange={setWriteToken}
                    />
                  )
                }
              />
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function Summary(p: {
  open: Incident[];
  lastScan: string | null;
  scanError: string | null;
  connected: boolean;
  everyFive: string;
  onScan: () => void;
  canScan: boolean;
}) {
  const perHour = p.open.reduce((s, i) => s + i.costPerHour, 0);
  const toMonthEnd = p.open.reduce((s, i) => s + i.projectedToMonthEnd, 0);
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 rounded-md ring-1 ring-kumo-line bg-kumo-base divide-x divide-dashed divide-kumo-line">
      <Figure label="Open incidents" value={String(p.open.length)} />
      <Figure label="Estimated cost now" value={`${money(perHour)}/h`} />
      <Figure label="By month end at this rate" value={money(toMonthEnd)} />
      <div className="p-4 flex flex-col justify-between gap-2">
        <div className="font-mono text-xs text-kumo-subtle flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${p.connected ? "bg-green-500" : "bg-red-500"}`}
            title={p.connected ? "Connected" : "Reconnecting"}
          />
          {p.lastScan ? `Scanned ${ago(p.lastScan)}` : "Not scanned yet"} ·{" "}
          {p.everyFive}
        </div>
        {p.scanError && (
          <div className="text-xs text-kumo-danger">
            Last scan failed: {p.scanError}
          </div>
        )}
        <button
          className={`${secondaryButton} self-start`}
          onClick={p.onScan}
          disabled={!p.canScan}
        >
          <ArrowClockwiseIcon size={14} /> Scan now
        </button>
      </div>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-4">
      <div className="font-mono text-xs text-kumo-subtle">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function Empty({ scanned }: { scanned: boolean }) {
  return (
    <div className="rounded-md ring-1 ring-kumo-line bg-kumo-base p-8 text-center">
      <div className="font-semibold">
        {scanned
          ? "Nothing running away right now"
          : "Waiting for the first scan"}
      </div>
      <p className="mt-2 text-sm text-kumo-subtle max-w-lg mx-auto">
        Ouroboros looks for Durable Object alarms that keep re-arming, D1
        queries that read the whole table, queues that feed themselves and
        Workers that call themselves. Costs are estimates from Cloudflare's list
        prices, not your invoice.
      </p>
    </div>
  );
}

function Secret(p: {
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <input
      type="password"
      className="w-full rounded-md px-3 py-1.5 text-sm bg-kumo-base text-kumo-default ring-1 ring-kumo-line outline-none"
      placeholder={p.placeholder}
      aria-label={p.placeholder}
      autoComplete="off"
      value={p.value}
      onChange={(e) => p.onChange(e.target.value)}
    />
  );
}
