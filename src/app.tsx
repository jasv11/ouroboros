import { useCallback, useEffect, useRef, useState } from "react";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import type { UIMessage } from "ai";
import { Badge, Button, Surface, Text } from "@cloudflare/kumo";
import { Streamdown } from "streamdown";
import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  MoonIcon,
  PaperPlaneRightIcon,
  StopIcon,
  SunIcon,
  TrashIcon,
  XCircleIcon
} from "@phosphor-icons/react";
import type { Chat } from "./chat";
import type { Incident, IncidentStatus, Monitor, State } from "./monitor";

const STATUS_LABEL: Record<IncidentStatus, string> = {
  diagnosing: "Writing explanation",
  awaiting_approval: "Waiting for approval",
  needs_code_change: "Needs a code change",
  rejected: "Rejected, nothing changed",
  expired: "Not approved within 7 days, nothing changed",
  dry_run: "Approved as a dry run, nothing changed",
  applied: "Fix applied, checking it worked",
  failed: "Fix failed",
  not_possible: "No automatic fix",
  resolved: "Resolved",
  still_happening: "Still happening after the fix"
};

const PATTERN_LABEL: Record<Incident["pattern"], string> = {
  do_alarm_loop: "Durable Object alarm loop",
  d1_full_scan: "D1 full-table scan"
};

// ── small helpers ─────────────────────────────────────────────────────

function money(n: number) {
  if (!Number.isFinite(n)) return "?";
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n === 0) return "$0";
  return `$${Number(n.toPrecision(2))}`;
}

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function textOf(m: UIMessage) {
  return m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

// localStorage can be unavailable (private windows, blocked storage).
const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      // not remembered, that's all
    }
  }
};

function visitorId() {
  let id = store.get("ouroboros-visitor");
  if (!id) {
    id = crypto.randomUUID();
    store.set("ouroboros-visitor", id);
  }
  return id;
}

function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.getAttribute("data-mode") === "dark"
  );
  const toggle = () => {
    const mode = dark ? "light" : "dark";
    setDark(!dark);
    document.documentElement.setAttribute("data-mode", mode);
    document.documentElement.style.colorScheme = mode;
    store.set("theme", mode);
  };
  return (
    <Button
      variant="secondary"
      shape="square"
      icon={dark ? <SunIcon size={16} /> : <MoonIcon size={16} />}
      onClick={toggle}
      aria-label="Toggle theme"
    />
  );
}

// ── incident card ─────────────────────────────────────────────────────

function IncidentCard({
  inc,
  canDecide,
  onDecide
}: {
  inc: Incident;
  canDecide: boolean;
  onDecide: (id: string, approve: boolean) => Promise<void>;
}) {
  const waiting = inc.status === "awaiting_approval";
  const [open, setOpen] = useState(waiting);
  const [busy, setBusy] = useState(false);

  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      await onDecide(inc.id, approve);
    } finally {
      setBusy(false);
    }
  };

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
              {PATTERN_LABEL[inc.pattern]} · first seen {ago(inc.firstSeen)} ·
              last seen {ago(inc.lastSeen)}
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
            ~<b>{money(inc.projectedToMonthEnd)}</b> by the end of the month at
            this rate
          </span>
        </div>
        <Text size="xs" variant="secondary">
          {STATUS_LABEL[inc.status] ?? inc.status}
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

          {inc.result && (inc.result.reason || inc.result.error) && (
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
              {!canDecide && (
                <Text size="xs" variant="secondary">
                  Enter the admin key above to approve or reject.
                </Text>
              )}
            </div>
          )}
        </div>
      )}
    </Surface>
  );
}

// ── incidents panel ───────────────────────────────────────────────────

function Incidents() {
  const [state, setState] = useState<State | null>(null);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [adminKey, setAdminKey] = useState(
    () => store.get("ouroboros-admin-key") ?? ""
  );

  const monitor = useAgent<Monitor, State>({
    agent: "Monitor",
    onStateUpdate: useCallback((s: State) => setState(s), []),
    onOpen: useCallback(() => setConnected(true), []),
    onClose: useCallback(() => setConnected(false), [])
  });

  const scan = async () => {
    try {
      const r = await monitor.stub.scanNow();
      setNotice(
        r.started
          ? "Scan started. Results show up here in a minute or two."
          : (r.reason ?? null)
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  };

  const decide = async (id: string, approve: boolean) => {
    try {
      await (approve
        ? monitor.stub.approve(id, adminKey)
        : monitor.stub.reject(id, adminKey));
      store.set("ouroboros-admin-key", adminKey);
      setNotice(approve ? "Approved." : "Rejected. Nothing will be changed.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  };

  const incidents = state?.incidents ?? [];
  const waiting = incidents.filter(
    (i) => i.status === "awaiting_approval"
  ).length;
  const last = state?.lastScan;

  return (
    <section className="min-h-0 flex flex-col">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div>
          <div className="flex items-center gap-2">
            <Text bold>
              Incidents{waiting ? ` · ${waiting} waiting for approval` : ""}
            </Text>
            <span
              className={`h-2 w-2 rounded-full ${connected ? "bg-green-500" : "bg-red-500"}`}
              title={connected ? "Connected" : "Reconnecting"}
            />
          </div>
          <Text size="xs" variant="secondary">
            {last ? `Last scan ${ago(last.at)}` : "No scan yet"} · runs every 5
            minutes
          </Text>
          {last?.error && (
            <Text size="xs" variant="secondary">
              Last scan failed: {last.error}
            </Text>
          )}
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon={<ArrowClockwiseIcon size={14} />}
          onClick={scan}
        >
          Scan now
        </Button>
      </div>

      {waiting > 0 && state?.approvalsEnabled && (
        <input
          type="password"
          className="mb-2 w-full rounded-lg px-3 py-1.5 text-sm bg-kumo-base text-kumo-default ring ring-kumo-line outline-none"
          placeholder="Admin key (needed to approve or reject)"
          aria-label="Admin key"
          autoComplete="off"
          value={adminKey}
          onChange={(e) => setAdminKey(e.target.value)}
        />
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
          <Surface className="rounded-xl p-4 ring ring-kumo-line">
            <Text size="sm" variant="secondary">
              Nothing running away right now. Ouroboros looks for Durable
              Objects whose alarms keep re-arming and D1 queries that read the
              whole table. Costs are estimates from Cloudflare's list prices,
              not your invoice.
            </Text>
          </Surface>
        ) : (
          incidents.map((inc) => (
            <IncidentCard
              key={inc.id}
              inc={inc}
              canDecide={Boolean(state?.approvalsEnabled && adminKey)}
              onDecide={decide}
            />
          ))
        )}
      </div>
    </section>
  );
}

// ── chat panel ────────────────────────────────────────────────────────

function ChatPanel() {
  const [name] = useState(visitorId);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const agent = useAgent<Chat>({ agent: "Chat", name });
  const { messages, sendMessage, clearHistory, stop, status } = useAgentChat({
    agent
  });
  const busy = status === "streaming" || status === "submitted";

  // Braces matter: some browsers return a Promise from scrollIntoView, and
  // React would try to call a returned value as the effect's cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    sendMessage({ role: "user", parts: [{ type: "text", text }] });
  };

  return (
    <section className="min-h-0 flex flex-col">
      <div className="flex items-center justify-between mb-2">
        <Text bold>Ask about your usage</Text>
        <Button
          variant="secondary"
          size="sm"
          shape="square"
          icon={<TrashIcon size={14} />}
          onClick={clearHistory}
          aria-label="Clear chat"
        />
      </div>
      <Surface className="flex-1 min-h-0 rounded-xl ring ring-kumo-line flex flex-col">
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 && (
            <Text size="sm" variant="secondary">
              For example: "What is costing the most right now?" or "Why is the
              alarm loop expensive?"
            </Text>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={
                m.role === "user" ? "flex justify-end" : "flex justify-start"
              }
            >
              <div
                className={`max-w-[90%] rounded-xl px-3 py-2 text-sm ${
                  m.role === "user"
                    ? "bg-kumo-brand text-white"
                    : "bg-kumo-base text-kumo-default"
                }`}
              >
                {m.role === "user" ? (
                  textOf(m)
                ) : (
                  <Streamdown>{textOf(m)}</Streamdown>
                )}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>
        <form
          className="flex gap-2 p-3 border-t border-kumo-line"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input
            className="flex-1 rounded-lg px-3 py-2 text-sm bg-kumo-base text-kumo-default ring ring-kumo-line outline-none"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question"
            aria-label="Message"
            maxLength={1000}
          />
          {busy ? (
            <Button
              variant="secondary"
              shape="square"
              icon={<StopIcon size={16} />}
              onClick={stop}
              aria-label="Stop"
            />
          ) : (
            <Button
              type="submit"
              variant="primary"
              shape="square"
              icon={<PaperPlaneRightIcon size={16} />}
              aria-label="Send"
            />
          )}
        </form>
      </Surface>
    </section>
  );
}

// ── page ──────────────────────────────────────────────────────────────

export default function App() {
  return (
    <div className="flex flex-col h-screen bg-kumo-elevated">
      <header className="px-5 py-3 bg-kumo-base border-b border-kumo-line">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-kumo-default">
              Ouroboros
            </h1>
            <Text size="xs" variant="secondary">
              Catches Cloudflare code that eats its own tail (and your bill).
            </Text>
          </div>
          <div className="flex items-center gap-2">
            <a
              className="text-sm text-kumo-subtle underline"
              href="https://github.com/jasv11/ouroboros"
              target="_blank"
              rel="noreferrer"
            >
              Source
            </a>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="flex-1 min-h-0 max-w-6xl w-full mx-auto grid grid-cols-1 md:grid-cols-2 gap-4 p-4">
        <Incidents />
        <ChatPanel />
      </main>
    </div>
  );
}
