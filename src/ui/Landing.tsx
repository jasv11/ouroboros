import { Button } from "@cloudflare/kumo";
import {
  ArrowRightIcon,
  ArrowSquareOutIcon,
  GithubLogoIcon
} from "@phosphor-icons/react";
import { Logo } from "./Logo";
import { Divider, Label } from "./parts";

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

type Props = { onConnect: () => void };

export function Landing({ onConnect }: Props) {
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
          <a className="text-kumo-subtle hover:text-kumo-default" href="#how">
            How it works
          </a>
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
      <header className="relative max-w-6xl mx-auto px-5 md:px-8 pt-14 pb-16">
        <div className="max-w-3xl">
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
              onClick={onConnect}
              className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover"
            >
              Watch your own account <ArrowRightIcon size={16} />
            </button>
            <a
              href={REPO}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-md bg-kumo-base px-4 py-2.5 text-sm font-medium ring-1 ring-kumo-line hover:ring-kumo-default"
            >
              <GithubLogoIcon size={16} /> View the source
            </a>
          </div>
          <p className="mt-4 font-mono text-xs text-kumo-subtle">
            Read-only token. Nothing changes without your approval. Free and
            open source.
          </p>
        </div>
        <figure className="mt-12 overflow-hidden rounded-md ring-1 ring-kumo-line bg-kumo-base">
          <div className="flex items-center gap-1.5 px-3 py-2 border-b border-dashed border-kumo-line">
            <span className="h-2 w-2 rounded-full bg-kumo-line" />
            <span className="h-2 w-2 rounded-full bg-kumo-line" />
            <span className="h-2 w-2 rounded-full bg-kumo-line" />
            <span className="ml-2 font-mono text-xs text-kumo-subtle">
              A test account with a queue loop and a Worker calling itself
            </span>
          </div>
          <img
            src="/demo.gif"
            alt="Ouroboros showing a queue feedback loop and a Worker calling itself on a test account, with the evidence, the exact fix request, and a question answered in the chat"
            width={1512}
            height={785}
            loading="lazy"
            className="block w-full h-auto"
          />
        </figure>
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
      <section
        id="how"
        className="relative max-w-6xl mx-auto px-5 md:px-8 py-16 scroll-mt-4"
      >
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
        <div className="max-w-6xl mx-auto px-5 md:px-8 pt-12 pb-8">
          <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <Logo /> Ouroboros
              </div>
              <p className="mt-3 max-w-xs text-sm text-kumo-subtle">
                Finds Cloudflare code that runs up the bill on its own, and
                fixes it only when you say so.
              </p>
            </div>
            <FooterLinks title="Product">
              <FooterLink onClick={onConnect}>Watch your account</FooterLink>
              <FooterLink href="#how">How it works</FooterLink>
              <FooterLink href={`${REPO}/blob/main/docs/FINDINGS.md`}>
                What the data shows
              </FooterLink>
            </FooterLinks>
            <FooterLinks title="Use it">
              <FooterLink href={`${REPO}/tree/main/cli`}>
                Command line
              </FooterLink>
              <FooterLink
                href={`${REPO}/tree/main/cli#use-it-from-a-coding-agent`}
              >
                MCP server
              </FooterLink>
              <FooterLink href={`${REPO}#development`}>
                Deploy your own copy
              </FooterLink>
            </FooterLinks>
            <FooterLinks title="Project">
              <FooterLink href={REPO}>Source on GitHub</FooterLink>
              <FooterLink href={`${REPO}/issues`}>Report an issue</FooterLink>
              <FooterLink href={`${REPO}/blob/main/LICENSE`}>
                License
              </FooterLink>
            </FooterLinks>
          </div>

          <div className="mt-12">
            <Divider />
          </div>
          <div className="pt-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between font-mono text-xs text-kumo-subtle">
            <span>
              MIT licensed · Built by{" "}
              <a
                href="https://github.com/jasv11"
                target="_blank"
                rel="noreferrer"
                className="hover:text-kumo-default"
              >
                Jaswanth Vadlamudi
              </a>
            </span>
            <span>
              An independent project, not affiliated with Cloudflare. Costs are
              estimates.
            </span>
          </div>
        </div>
      </footer>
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

function FooterLinks({
  title,
  children
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="font-mono text-xs uppercase tracking-wider text-kumo-subtle">
        {title}
      </div>
      <ul className="mt-3 space-y-2 text-sm">{children}</ul>
    </div>
  );
}

function FooterLink({
  href,
  onClick,
  children
}: {
  href?: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const cls = "text-kumo-default hover:text-accent";
  const external = href?.startsWith("http");
  return (
    <li>
      {onClick ? (
        <button className={cls} onClick={onClick}>
          {children}
        </button>
      ) : (
        <a
          className={cls}
          href={href}
          {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
        >
          {children}
        </a>
      )}
    </li>
  );
}
