import { useCallback, useState } from "react";
import { useAgent } from "agents/react";
import { Badge, Button } from "@cloudflare/kumo";
import {
  ArrowRightIcon,
  ArrowSquareOutIcon,
  GithubLogoIcon
} from "@phosphor-icons/react";
import type { Incident, Monitor, State } from "../monitor";
import { Logo } from "./Logo";
import { ago, money } from "./lib";

const REPO = "https://github.com/jasv11/ouroboros";

const INCIDENTS = [
  {
    amount: "$34,895",
    what: "in 8 days, with zero users",
    how: "onStart() called setAlarm() on every wake-up",
    href: "https://news.ycombinator.com/item?id=47787042"
  },
  {
    amount: "1.476T",
    what: "D1 rows read",
    how: "a query on a column with no index",
    href: "https://dev.to/howardzlh/why-cloudflare-bills-spike-8-d1-and-durable-objects-cases-from-2026-288a"
  },
  {
    amount: "$10,811",
    what: "from one alarm loop",
    how: "AI-written Durable Object code that re-armed itself",
    href: "https://aiidelist.com/blog/cloudflare-10811-bill-codex-durable-objects-alarm-loop"
  },
  {
    amount: "~4 weeks",
    what: "before anyone noticed",
    how: "a Worker consuming and producing the same queue",
    href: "https://community.cloudflare.com/t/worker-queue-feedback-loop-generated-5-000-bill-possibly-20-000/900297"
  }
];

const SHORT_PATTERN: Record<Incident["pattern"], string> = {
  do_alarm_loop: "alarm loop",
  d1_full_scan: "full-table scan",
  queue_loop: "queue loop",
  worker_self_fetch: "self-calling"
};

type Props = { onOpenDemo: () => void; onConnect: () => void };

export function Landing({ onOpenDemo, onConnect }: Props) {
  return (
    <div className="relative min-h-screen bg-kumo-canvas text-kumo-default overflow-x-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-full max-w-6xl -translate-x-1/2 md:block"
      >
        <div className="rail absolute inset-y-0 left-0 w-px" />
        <div className="rail absolute inset-y-0 right-0 w-px" />
      </div>
      <nav className="relative max-w-6xl mx-auto px-5 md:px-8 py-5 flex items-center justify-between">
        <a href="/" className="flex items-center gap-2 font-semibold">
          <Logo /> Ouroboros
        </a>
        <div className="flex items-center gap-4 text-sm">
          <button
            className="text-kumo-subtle hover:text-kumo-default"
            onClick={onOpenDemo}
          >
            Live demo
          </button>
          <a
            className="text-kumo-subtle hover:text-kumo-default inline-flex items-center gap-1"
            href={REPO}
            target="_blank"
            rel="noreferrer"
          >
            <GithubLogoIcon size={16} /> GitHub
          </a>
        </div>
      </nav>

      <Divider />
      <header className="relative max-w-6xl mx-auto px-5 md:px-8 pt-14 pb-20 grid gap-10 md:grid-cols-[1.1fr_1fr] items-center">
        <div>
          <Label>Cost loops on Cloudflare</Label>
          <h1 className="mt-4 text-4xl md:text-5xl font-semibold tracking-tight leading-[1.1]">
            Find the Cloudflare code that's quietly running up your bill.
          </h1>
          <p className="mt-5 text-lg text-kumo-subtle max-w-xl">
            Some bugs cost money with nobody using your app: an alarm that
            re-arms forever, a query that reads the whole table. Ouroboros finds
            the one resource doing it, explains why, and proposes a fix that
            runs only when you approve it.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              onClick={onOpenDemo}
              className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover"
            >
              See it catch a live bug <ArrowRightIcon size={16} />
            </button>
            <button
              onClick={onConnect}
              className="inline-flex items-center gap-2 rounded-md bg-kumo-base px-4 py-2.5 text-sm font-medium ring-1 ring-kumo-line hover:ring-kumo-default"
            >
              Watch your own account
            </button>
          </div>
          <p className="mt-4 font-mono text-xs text-kumo-subtle">
            Read-only token. Nothing changes without your approval. Free and
            open source.
          </p>
        </div>
        <LivePreview onOpen={onOpenDemo} />
      </header>

      <Divider />
      <section className="relative">
        <div className="max-w-6xl mx-auto px-5 md:px-8 py-16">
          <Label n={1}>The problem</Label>
          <h2 className="mt-3 text-2xl md:text-3xl font-semibold tracking-tight">
            The invoice is usually the first alert
          </h2>
          <p className="mt-2 text-kumo-subtle max-w-2xl">
            Cloudflare bills by usage. These are public reports from 2026, and
            in most of them nobody knew until the bill arrived.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {INCIDENTS.map((i) => (
              <a
                key={i.amount}
                href={i.href}
                target="_blank"
                rel="noreferrer"
                className="group rounded-md bg-kumo-base ring-1 ring-kumo-line p-5 hover:ring-accent transition-shadow"
              >
                <div className="text-3xl font-semibold tabular-nums">
                  {i.amount}
                </div>
                <div className="mt-1 text-sm font-medium">{i.what}</div>
                <div className="mt-3 text-sm text-kumo-subtle">{i.how}</div>
                <div className="mt-4 font-mono text-xs text-kumo-subtle inline-flex items-center gap-1 group-hover:text-accent">
                  Source <ArrowSquareOutIcon size={12} />
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      <Divider />
      <section className="relative max-w-6xl mx-auto px-5 md:px-8 py-16">
        <Label n={2}>How it works</Label>
        <h2 className="mt-3 text-2xl md:text-3xl font-semibold tracking-tight">
          From usage numbers to one approved fix
        </h2>
        <ol className="mt-10 grid gap-px overflow-hidden rounded-md bg-kumo-line ring-1 ring-kumo-line md:grid-cols-3">
          <Step n={1} title="Reads your usage">
            Every five minutes it pulls per-resource numbers from Cloudflare's
            GraphQL Analytics API: alarm runs per Durable Object class, rows
            read per D1 query, writes per queue, and calls a Worker makes to
            itself.
          </Step>
          <Step n={2} title="Rules find it, AI explains it">
            Plain, tested rules decide what's wrong, so a model can't invent an
            incident. Llama 3.3 on Workers AI then explains it in words you can
            act on.
          </Step>
          <Step n={3} title="You approve the fix">
            One targeted change, shown as the exact API request: roll back that
            Worker, add that index, or pause that queue. Without write access
            it's a dry run.
          </Step>
        </ol>
      </section>

      <Divider />
      <section className="relative max-w-6xl mx-auto px-5 md:px-8 py-16">
        <Label n={3}>Where it runs</Label>
        <h2 className="mt-3 text-2xl md:text-3xl font-semibold tracking-tight">
          Use it where you work
        </h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <Way
            title="In the browser"
            action={
              <Button variant="secondary" size="sm" onClick={onConnect}>
                Connect an account
              </Button>
            }
          >
            Paste a read-only token. Ouroboros finds the account from it, and
            the token never leaves your browser.
          </Way>
          <Way title="In the terminal or CI" code="npx ouroboros-cf scan">
            Same detectors, run on your machine. Exits non-zero when it finds
            something, so it fits a scheduled CI job.
          </Way>
          <Way title="In your coding agent" code="npx ouroboros-cf mcp">
            An MCP server for Claude Code, Codex and Cursor.{" "}
            <code>check_code</code> catches the pattern before deploy, and{" "}
            <code>scan_account</code> checks after.
          </Way>
        </div>
      </section>

      <Divider />
      <section className="relative">
        <div className="max-w-6xl mx-auto px-5 md:px-8 py-16 grid gap-8 md:grid-cols-2">
          <div>
            <Label n={4}>Safety</Label>
            <h2 className="mt-3 text-2xl md:text-3xl font-semibold tracking-tight">
              Built to be trusted with an account
            </h2>
            <p className="mt-2 text-kumo-subtle">
              It's a tool that looks at your bill, so it's careful by default.
            </p>
          </div>
          <ul className="space-y-3 text-sm">
            <Point>
              Read-only token for scanning. It can't change anything.
            </Point>
            <Point>
              Every fix waits for a person to approve it, and shows the request
              first.
            </Point>
            <Point>
              No write token, no change: an approved fix is a dry run.
            </Point>
            <Point>
              Connected tokens stay in your browser; disconnecting deletes your
              data.
            </Point>
            <Point>
              Costs are labelled as estimates. They come from list prices, not
              your invoice.
            </Point>
          </ul>
        </div>
      </section>

      <Divider />
      <footer className="relative">
        <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 flex flex-wrap items-center justify-between gap-3 text-sm text-kumo-subtle">
          <span className="flex items-center gap-2">
            <Logo size={16} /> Ouroboros · MIT · runs on Cloudflare Workers
          </span>
          <a
            href={REPO}
            target="_blank"
            rel="noreferrer"
            className="hover:text-kumo-default"
          >
            Source on GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}

/** The demo account's newest incident, live, so the page shows the tool working. */
function LivePreview({ onOpen }: { onOpen: () => void }) {
  const [state, setState] = useState<State | null>(null);
  useAgent<Monitor, State>({
    agent: "Monitor",
    name: "default",
    onStateUpdate: useCallback((s: State) => setState(s), [])
  });
  const inc = state?.incidents[0];

  return (
    <button
      onClick={onOpen}
      className="text-left rounded-md bg-kumo-base ring-1 ring-kumo-line p-5 hover:ring-accent transition-shadow"
    >
      <div className="flex items-center justify-between font-mono text-xs text-kumo-subtle">
        <span className="inline-flex items-center gap-2 uppercase tracking-wider">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full rounded-full bg-kumo-danger opacity-60 animate-ping" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-kumo-danger" />
          </span>
          Live from the demo account
        </span>
        {state?.lastScan && <span>scanned {ago(state.lastScan.at)}</span>}
      </div>

      {inc ? (
        <div className="mt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="font-semibold">{inc.resource}</div>
            <Badge
              variant={inc.severity === "high" ? "destructive" : "secondary"}
            >
              {SHORT_PATTERN[inc.pattern]}
            </Badge>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <Stat label="per hour (est.)" value={money(inc.costPerHour)} />
            <Stat
              label="by month end at this rate"
              value={money(inc.projectedToMonthEnd)}
            />
          </div>
          {inc.request && (
            <pre className="mt-4 rounded-md bg-kumo-recessed p-3 text-xs font-mono whitespace-pre-wrap break-all text-kumo-subtle">
              {`${inc.request.method} ${inc.request.path}\n${inc.request.body}`}
            </pre>
          )}
          <div className="mt-4 text-sm font-medium text-accent inline-flex items-center gap-1">
            Open the incident <ArrowRightIcon size={14} />
          </div>
        </div>
      ) : (
        <div className="mt-4 text-sm text-kumo-subtle">
          {state
            ? "No incident right now. The demo's bugs run on demand; open the demo to see past ones."
            : "Connecting to the demo account..."}
        </div>
      )}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-kumo-recessed px-3 py-2">
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      <div className="font-mono text-xs text-kumo-subtle">{label}</div>
    </div>
  );
}

function Step({
  n,
  title,
  children
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="bg-kumo-base p-6">
      <div className="font-mono text-xs text-accent">STEP 0{n}</div>
      <div className="mt-2 font-semibold">{title}</div>
      <p className="mt-2 text-sm text-kumo-subtle">{children}</p>
    </li>
  );
}

function Way({
  title,
  code,
  action,
  children
}: {
  title: string;
  code?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-md bg-kumo-base ring-1 ring-kumo-line p-5 flex flex-col">
      <div className="font-semibold">{title}</div>
      <p className="mt-2 text-sm text-kumo-subtle flex-1">{children}</p>
      {code && (
        <pre className="mt-4 rounded-md bg-kumo-recessed px-3 py-2 text-xs font-mono">
          {code}
        </pre>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function Point({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-accent" />
      <span>{children}</span>
    </li>
  );
}

function Divider() {
  return <div aria-hidden="true" className="dash-x relative w-full" />;
}

/** Small monospace section label, e.g. "[01] THE PROBLEM". */
function Label({ n, children }: { n?: number; children: React.ReactNode }) {
  return (
    <div className="font-mono text-xs uppercase tracking-wider text-kumo-subtle">
      {n !== undefined && <span className="text-accent">[0{n}] </span>}
      {children}
    </div>
  );
}
