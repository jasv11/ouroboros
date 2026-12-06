# Ouroboros

_Catches Cloudflare code that eats its own tail (and your bill)._

Ouroboros watches a Cloudflare account for usage that runs away on its own: Durable Object alarms that re-arm forever, D1 queries that read the whole table on every call, queues that feed themselves, Workers that call themselves. It names the one resource causing it, explains why in plain English, and proposes a fix for that resource only. Nothing changes until you approve it.

**Try it:** https://ouroboros.mworks1404.workers.dev with a read-only token. The recording below is from a test account with all four bugs planted. Costs shown are estimates.

![Ouroboros on a test account: a queue feedback loop and a Worker calling itself, each with its evidence and the exact fix request, and a question answered in the chat](public/demo.gif)

[![ci](https://github.com/jasv11/ouroboros/actions/workflows/ci.yml/badge.svg)](https://github.com/jasv11/ouroboros/actions/workflows/ci.yml)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jasv11/ouroboros)

## Why

Cloudflare bills by usage, and the bugs that hurt run without any users:

- A Durable Object's `onStart()` called `setAlarm()` on every wake without checking for an existing alarm: **$34,895 in 8 days, zero users** ([HN](https://news.ycombinator.com/item?id=47787042)).
- An AI-written alarm loop: **$10,811** ([write-up](https://aiidelist.com/blog/cloudflare-10811-bill-codex-durable-objects-alarm-loop)).
- D1 bills rows _read_. A query without an index reads the whole table every time. One case reached **1.476 trillion rows** ([8 cases from 2026](https://dev.to/howardzlh/why-cloudflare-bills-spike-8-d1-and-durable-objects-cases-from-2026-288a)).
- A Worker that produced into and consumed from the same queue ran for about four weeks: **~$4,915** ([Cloudflare Community](https://community.cloudflare.com/t/worker-queue-feedback-loop-generated-5-000-bill-possibly-20-000/900297)).

In most of these, the first sign was the invoice. [Spend Management](https://blog.cloudflare.com/spend-management/) (beta, Nov 2026) can cap spend, but it caps a whole product for the whole account and doesn't say which Worker or query caused it. Ouroboros works one level down: which resource, why, and a fix for just that.

## Use it

1. **Watch your own account.** Click _Watch your own account_, create a token from the pre-filled link (read-only: Account Analytics, Billing, Workers Scripts, Queues, R2), and paste it. Ouroboros finds the account from the token. The token stays in your browser and is sent with each scan. Scans run every 5 minutes while the page is open.
2. **From a terminal or a coding agent.** `npx ouroboros-cf scan` checks an account, and `npx ouroboros-cf check .` looks for loop patterns in code before you deploy. `npx ouroboros-cf mcp` exposes both to Claude Code, Codex or Cursor. Everything runs locally with your token. See [cli/README.md](cli/README.md).
3. **Deploy your own copy.** Use the button above, or see [Development](#development). Set `SHOW_OWN_ACCOUNT` to `"true"` in `wrangler.jsonc`, and your copy scans your account every 5 minutes with the tab closed, using a token you store as a Worker secret, and shows it in the UI. It is off by default because anyone with the URL could then see its incidents; while it is off, the cron does nothing. Without a write token, an approved fix is a dry run that shows the exact request.

## What it detects

| Pattern                   | Signal                                                                                                                                                                         | Proposed fix                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Durable Object alarm loop | Many `type = "alarm"` invocations per hour in `durableObjectsInvocationsAdaptiveGroups`, at least 90% of the class's invocations, far above its baseline from the previous day | Roll the Worker back to the previous version (Deployments API)         |
| D1 full-table scan        | A query in `d1QueriesAdaptiveGroups` that reads hundreds or thousands of rows per row it returns                                                                               | `CREATE INDEX` on the filtered columns, worked out from the query text |
| Queue feedback loop       | A queue whose consumer Worker is also one of its producers (REST queues list), with writes in `queueMessageOperationsAdaptiveGroups` far above the previous day                | Pause delivery on the queue (`PATCH /queues/{id}`)                     |
| Worker calling itself     | Subrequests in `workersSubrequestsAdaptiveGroups` from a Worker to its own `workers.dev` name or custom domain, far above the previous day                                     | Roll the Worker back to the previous version                           |

The fields used, and how they behave (lag, sampling, `scriptName` showing up as `__unknown__`), are in [docs/FINDINGS.md](docs/FINDINGS.md).

## How it works

```
cron (5 min) or browser
        │
        ▼
Monitor agent (one per account) ── collect: GraphQL Analytics + REST
        │                       ── detect: rules in src/core/detect.ts
        │                       ── incidents and scans in SQLite
        ▼ new incident
IncidentWorkflow ── explain with Llama 3.3 ── wait up to 7 days for a decision
        ▲
        │ approve / reject
Browser ── incidents, evidence, the exact API request ── chat (one Chat agent per visitor)
```

- **Rules decide; the model explains.** Detection is plain, tested code. Llama 3.3 on Workers AI gets the evidence and writes the note. It never sees costs, so it can't quote stale ones, and if it fails a fixed template is used.
- **The fix runs at approval time.** Credentials are never put in workflow parameters. An approved fix is checked again on scans after 20 minutes.
- **No alarms of its own.** The demo account is scanned by the Worker's cron, and connected accounts by the open page. Ouroboros can't become the loop it looks for.

## Safety

- **Read-only by default.** The scan token can read usage and settings and can't change anything.
- **Every fix needs a decision.** On a self-hosted deployment, approving needs `ADMIN_KEY` (approvals are off without it). On a connected account it needs your token.
- **Dry run unless you add write access.** Without a write token, an approved fix records the request it would have sent and changes nothing. A connected account's write token is pasted at approval time and used once.
- **Tokens aren't stored for connected accounts.** Monitor names are an HMAC of the account ID, so they can't be guessed. _Disconnect_ deletes that account's incidents.
- **Separate visitors.** Each visitor gets their own chat, limited to 20 messages an hour, and it can't change anything.
- **The demo can't run up a bill.** Each planted bug has a hard stop (900 alarms; D1 scans for 20 minutes), every route needs a key, and the account is on Workers Free.

## Limitations

- **Costs are estimates.** They come from Workers Paid list prices ([DO](https://developers.cloudflare.com/durable-objects/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/)) and ignore included allowances. Cloudflare says the analytics datasets aren't its billing source, and they're sampled.
- **Detection lags 10–25 minutes.** Durable Object data can take ~9 minutes to appear, and the newest 10 minutes are skipped.
- **Connected accounts are only scanned while the page is open.** Ouroboros still reads back up to the start of its window when you return. Deploy your own copy for scanning around the clock.
- **Rollbacks can fail.** Cloudflare blocks them when bindings or Durable Object migrations changed. When there's no earlier version, the incident says a code change is needed.
- **Simple queries only.** The index suggestion handles one table with equality or range filters, and declines joins.

## Development

```sh
npm install
cp .dev.vars.example .dev.vars   # fill in the values
npm run dev                      # http://localhost:5173
npm test                         # unit tests (node --test)
npm run check                    # format, lint, types
npm run deploy                   # then `wrangler secret put` each value from .dev.vars
```

`demo/` is the test Worker used for the recording above. Deploy it twice, so there's a good version to roll back to:

```sh
npx wrangler queues create ouroboros-demo-loop
npx wrangler deploy -c demo/wrangler.jsonc --var ALARM_BUG:off
npx wrangler secret put DEMO_KEY -c demo/wrangler.jsonc
npx wrangler deploy -c demo/wrangler.jsonc --var ALARM_BUG:on
curl -X POST -H "x-demo-key: $DEMO_KEY" https://ouroboros-demo.<you>.workers.dev/start-alarms
curl -X POST -H "x-demo-key: $DEMO_KEY" https://ouroboros-demo.<you>.workers.dev/start-scan
curl -X POST -H "x-demo-key: $DEMO_KEY" https://ouroboros-demo.<you>.workers.dev/start-queue
curl -X POST -H "x-demo-key: $DEMO_KEY" https://ouroboros-demo.<you>.workers.dev/start-self
```

Each bug stops on its own (see the limits at the top of `demo/src/index.js`), and `POST /stop` stops all of them.

Built on Workers, the [Agents SDK](https://developers.cloudflare.com/agents/), Workflows, Durable Objects and Workers AI, starting from [`cloudflare/agents-starter`](https://github.com/cloudflare/agents-starter). Written by [Jaswanth Vadlamudi](https://github.com/jasv11) with Claude Code. MIT licensed.
