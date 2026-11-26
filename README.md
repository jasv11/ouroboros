# Ouroboros

_Catches Cloudflare code that eats its own tail (and your bill)._

Ouroboros watches a Cloudflare account for usage that runs away on its own, finds the one resource causing it, explains why in plain English, and proposes a targeted fix that runs only after you approve it.

Live demo: https://ouroboros.mworks1404.workers.dev (watching a demo account; costs shown are estimates)

## The problem

Cloudflare bills by usage. A single bug can loop for days before anyone notices, and the first sign is often the invoice:

- A Durable Object's `onStart()` called `setAlarm()` on every wake-up without checking for an existing alarm. It cost **$34,895 in 8 days with zero users** ([Hacker News](https://news.ycombinator.com/item?id=47787042)).
- An AI-written Durable Object alarm loop produced a **$10,811** bill ([write-up](https://aiidelist.com/blog/cloudflare-10811-bill-codex-durable-objects-alarm-loop)).
- D1 bills rows _read_, not rows returned. Queries without an index read the whole table on every call. One case read **1.476 trillion rows** ([8 cases from 2026](https://dev.to/howardzlh/why-cloudflare-bills-spike-8-d1-and-durable-objects-cases-from-2026-288a)).
- A Worker that was both producer and consumer of the same queue ran for about four weeks, at around **$4,915** ([Cloudflare Community](https://community.cloudflare.com/t/worker-queue-feedback-loop-generated-5-000-bill-possibly-20-000/900297)).

Cloudflare's [Spend Management](https://blog.cloudflare.com/spend-management/) (beta, Nov 2026) caps spend per product per account and pauses the whole product when the cap is hit. It doesn't say which Worker, Durable Object class or query caused the spend, or why. Ouroboros fills that gap: per-resource detection, an explanation, and a fix for just that resource.

## What it detects today

| Pattern                   | Signal (from Cloudflare's GraphQL Analytics API)                                                                                             | Proposed fix                                                   |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Durable Object alarm loop | Many invocations with `type = "alarm"` per hour, at least 90% of the class's invocations, well above its baseline from the previous 24 hours | Roll the Worker back to the previous version (Deployments API) |
| D1 full-table scan        | A query (`d1QueriesAdaptiveGroups.query`) reading hundreds or thousands of rows per row returned                                             | `CREATE INDEX` on the filtered column(s), from the query text  |

Planned next: queue feedback loops (a Worker that consumes and produces the same queue, read from its bindings) and Worker self-recursion (subrequests to its own hostname).

## How it works

```
 Worker cron (every 5 min)
        |
        v
 Ouroboros agent (Durable Object, Agents SDK) --- incidents, scans, chat in SQLite
        |
        v
 ScanWorkflow:     collect usage (GraphQL + REST)  ->  rule-based detectors  ->  record incidents
        |
        v  one per new incident
 IncidentWorkflow: prepare fix -> explain (Llama 3.3) -> wait for approval -> apply -> re-check after 20 min
        ^
        |  Approve / Reject (needs ADMIN_KEY)
 React UI: incidents with evidence and the exact API request; chat about your usage
```

- **Rules find the problem; the LLM only explains it.** Detection is plain code with unit tests (`src/core/detect.ts`). The model (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` on Workers AI) gets the numbers and is told not to add any, so it can't invent an incident. If the model call fails, a fixed template is used.
- **Workflows make every step durable.** Each step's result is saved, GraphQL calls retry with backoff, and the approval wait (`waitForApproval`, up to 7 days) survives restarts.
- **Ouroboros sets no alarms of its own.** The Worker's cron wakes the agent, so it can't become the loop it is looking for.

## Safety model

- **Read-only by default.** The default token has Account Analytics, Billing, Workers Metadata, Queues and R2 Storage, all Read. It can see usage and configuration, not change anything.
- **Every fix needs an explicit approval** with the admin key (`ADMIN_KEY`). Approvals are off when no key is set.
- **Dry run unless you add a write token.** Without `FIX_API_TOKEN`, an approved fix records the exact request it would have sent (method, path, JSON body) and changes nothing. With it, Ouroboros sends that one request.
- **Tokens are only Worker secrets** (`wrangler secret put`, or a git-ignored `.dev.vars` locally). They are never logged or shown in the UI.
- **The demo app can't run up a bill.** Each bug has a hard stop (900 alarms; D1 scans only for 20 minutes after you start them), every route needs a key, and it runs on a Workers Free account, where limits stop things instead of billing.

## Limitations

- **Costs are estimates.** They use Cloudflare's list prices for Workers Paid ([DO](https://developers.cloudflare.com/durable-objects/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/pricing/)) and ignore included allowances. Cloudflare says its analytics datasets are not its billing source, and they are sampled: a 500-row insert showed up as 544 rows.
- **Data lags.** D1 and Workers data showed up in GraphQL within 1–2 minutes. The first Durable Object rows took about 9 minutes. Ouroboros skips the newest 10 minutes of data.
- **`scriptName` is `__unknown__`** in this account's analytics, so resources are matched to Workers through `namespaceId` and the REST API.
- **A rollback isn't always possible.** Cloudflare blocks it if bindings or Durable Object migrations changed. When there's no earlier version, the fix is a code change, and the incident says so.
- **The index suggestion handles simple queries only** (one table, equality or range filters). It refuses joins rather than guess.
- **One account per deployment.** No multi-tenant login yet.

Phase 0 findings, with the exact GraphQL fields used, are in [`docs/FINDINGS.md`](docs/FINDINGS.md).

## Run it yourself

```sh
npm install
# .dev.vars (git-ignored):
#   CF_ACCOUNT_ID=...
#   CF_API_TOKEN=...   read-only token, scopes above
#   ADMIN_KEY=...      any long random string
npm run dev            # http://localhost:5173
npm test               # detector unit tests
npm run deploy         # then: wrangler secret put CF_ACCOUNT_ID / CF_API_TOKEN / ADMIN_KEY
```

Optional: `wrangler secret put FIX_API_TOKEN` with Workers Scripts Write (for rollbacks) and D1 Edit (for indexes) to make approved fixes real. Set `DEMO_MODE` to `"false"` in `wrangler.jsonc` for real-world thresholds.

### The demo victim

```sh
npx wrangler deploy -c demo/wrangler.jsonc --var ALARM_BUG:off   # good version
npx wrangler secret put DEMO_KEY -c demo/wrangler.jsonc
npx wrangler deploy -c demo/wrangler.jsonc --var ALARM_BUG:on    # buggy version
curl -X POST -H "x-demo-key: $DEMO_KEY" https://ouroboros-demo.<you>.workers.dev/start-alarms
curl -X POST -H "x-demo-key: $DEMO_KEY" https://ouroboros-demo.<you>.workers.dev/start-scan
```

## Built with

Cloudflare Workers, Agents SDK (`AIChatAgent`, `AgentWorkflow`), Workflows, Durable Objects (SQLite), Workers AI (Llama 3.3), the GraphQL Analytics API and REST API. Started from [`cloudflare/agents-starter`](https://github.com/cloudflare/agents-starter).

Built by [Jaswanth Vadlamudi](https://github.com/jasv11) with Claude Code.
