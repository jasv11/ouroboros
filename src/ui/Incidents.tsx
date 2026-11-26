import { useCallback, useEffect, useState } from "react";
import { useAgent } from "agents/react";
import { Surface, Text } from "@cloudflare/kumo";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import type { Credentials, Monitor, State } from "../monitor";
import { IncidentCard } from "./IncidentCard";
import { Label, secondaryButton } from "./parts";
import { ago, DEMO, errorText, prefs, tokens, type Workspace } from "./lib";

const AUTO_SCAN_MS = 5 * 60_000;

const field =
  "w-full rounded-md px-3 py-1.5 text-sm bg-kumo-base text-kumo-default ring ring-kumo-line outline-none";

export function Incidents({ workspace }: { workspace: Workspace }) {
  const [state, setState] = useState<State | null>(null);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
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

  const own = workspace.monitor === DEMO.monitor;
  const token = own ? null : tokens.get(workspace.monitor);

  const creds = (): Credentials =>
    own
      ? { adminKey }
      : { token: token ?? undefined, writeToken: writeToken || undefined };

  const scan = useCallback(
    async (quiet = false) => {
      try {
        const r = await monitor.stub.scanNow(token ? { token } : {});
        if (!quiet) setNotice(r.started ? null : (r.reason ?? null));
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
    try {
      if (approve) {
        const r = await monitor.stub.approve(id, creds());
        setNotice(
          r.status === "applied"
            ? "Fix applied. Ouroboros checks it worked in about 20 minutes."
            : (r.reason ?? r.error ?? null)
        );
      } else {
        await monitor.stub.reject(id, creds());
        setNotice("Rejected. Nothing was changed.");
      }
      if (own) prefs.set("ouroboros-admin-key", adminKey);
      setWriteToken("");
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  const incidents = state?.incidents ?? [];
  const waiting = incidents.filter((i) => i.status === "awaiting_approval");
  const last = state?.lastScan;
  const canDecide = own
    ? Boolean(state?.approvalsEnabled && adminKey)
    : Boolean(token);

  return (
    <section className="min-h-0 flex flex-col">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <Label n={1}>
              Incidents
              {waiting.length ? ` · ${waiting.length} waiting` : ""}
            </Label>
            <span
              className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-green-500" : "bg-red-500"}`}
              title={connected ? "Connected" : "Reconnecting"}
            />
          </div>
          <Text size="xs" variant="secondary">
            {last ? `Last scan ${ago(last.at)}` : "No scan yet"}
            {own
              ? " · every 5 minutes"
              : " · every 5 minutes while this page is open"}
          </Text>
          {last?.error && (
            <Text size="xs" variant="secondary">
              Last scan failed: {last.error}
            </Text>
          )}
        </div>
        <button
          className={secondaryButton}
          onClick={() => scan()}
          disabled={!own && !token}
        >
          <ArrowClockwiseIcon size={14} /> Scan now
        </button>
      </div>

      {waiting.length > 0 && own && state?.approvalsEnabled && (
        <input
          type="password"
          className={`mb-2 ${field}`}
          placeholder="Admin key, to approve or reject"
          aria-label="Admin key"
          autoComplete="off"
          value={adminKey}
          onChange={(e) => setAdminKey(e.target.value)}
        />
      )}
      {waiting.length > 0 && !own && (
        <input
          type="password"
          className={`mb-2 ${field}`}
          placeholder="Write token (optional). Without it, approving is a dry run."
          aria-label="Write token"
          autoComplete="off"
          value={writeToken}
          onChange={(e) => setWriteToken(e.target.value)}
        />
      )}
      {!own && !token && (
        <Text size="sm" variant="secondary">
          This tab doesn't have the token for this account. Connect it again to
          scan.
        </Text>
      )}

      {notice && (
        <div className="mb-2 text-sm text-kumo-default">
          {notice}{" "}
          <button
            className="text-xs underline text-kumo-subtle"
            onClick={() => setNotice(null)}
          >
            dismiss
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto space-y-3 pr-1">
        {incidents.length === 0 ? (
          <Surface className="rounded-md p-4 ring-1 ring-kumo-line">
            <Text size="sm" variant="secondary">
              Nothing running away right now. Ouroboros looks for Durable Object
              alarms that keep re-arming, D1 queries that read the whole table,
              queues that feed themselves and Workers that call themselves.
              Costs are estimates from Cloudflare's list prices, not your
              invoice.
            </Text>
          </Surface>
        ) : (
          incidents.map((inc) => (
            <IncidentCard
              key={inc.id}
              incident={inc}
              canDecide={canDecide}
              onDecide={decide}
            />
          ))
        )}
      </div>
    </section>
  );
}
