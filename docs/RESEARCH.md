# Ouroboros: research notes

Researched 23 Nov 2026. Phase 0 checks of the data sources are in `FINDINGS.md`.

**One line:** Cloudflare's new spending cap pauses a whole product across your account. Ouroboros finds the one Worker, Durable Object, queue or query that is burning money, explains why in plain English, and fixes just that, with your approval.

## 1. The problem is real and recurring

| Incident                   | Product                            | Root cause                                                                                                                                                | Cost                                             | How long until noticed                            |
| -------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------- |
| HN, Apr 2026               | Durable Objects                    | `onStart()` called `setAlarm()` on every wake-up without checking for an existing alarm; 60+ preview deployments amplified it; ~930 billion row reads/day | $34,895 in 8 days, zero users                    | ~8 days, then the invoice                         |
| Blog, Oct 2026             | Durable Objects                    | AI-written alarm loop                                                                                                                                     | $10,811                                          | After the invoice; refund outcome disputed        |
| CF Community               | Workers + Queues                   | Worker was producer and consumer of the same queue; ~14M requests/day                                                                                     | ~$4,915 (maybe $20k)                             | ~4 weeks, killed manually                         |
| CF Community               | R2 → Queue → Worker → R2           | Worker's own writes re-triggered the R2 event notification                                                                                                | ~$818                                            | Pre-invoice dispute                               |
| r/CloudFlare, May 2026     | Workers (memory service, 81 users) | Bugs repeated the same work                                                                                                                               | ~$36,000                                         | After the invoice                                 |
| Little Bear Apps, Jan 2026 | D1                                 | Usual bill $5                                                                                                                                             | $4,868 (waived)                                  | Invoice                                           |
| 7 CF Community cases, 2026 | D1                                 | Full-table scans (missing index), crawler hitting 380k pages, backfill loop after migration                                                               | $176 to $4,115; one had 1.476 trillion rows read | "The first sign was the invoice or a quota email" |

Patterns that cause bills to spike:

1. **Durable Object alarm loop**: alarms re-arm forever; requests near zero.
2. **D1 full scan**: D1 bills rows _read_, not returned; a missing index means every request reads the whole table. A crawler or bot multiplies it.
3. **Queue feedback loop**: a consumer sends to its own queue; retries with no limit.
4. **R2 event-notification recursion**: a Worker writes to the bucket that triggers it.
5. **Worker self-fetch recursion**: a Worker fetches its own route.
6. **Cron or backfill re-doing work**: the same rows re-inserted every run.

## 2. What exists today, and the gap

- **Spend Management** (Cloudflare, beta, 13 Nov 2026): only Workers and Durable Objects, PayGo only. It is per product per account; there is no per-Worker cap. When the limit is hit, "your product is paused automatically", which rejects all new invocations of that product (static assets still served). Enforcement is asynchronous, so spend can overshoot. It has no anomaly detection and no root cause. Cloudflare says per-application caps are a future idea.
- **Budget alerts**: on by default since Jul 2026, but email only. They don't stop anything.
- **Billable usage dashboard**: daily cost per product, no per-script breakdown.
- **usage-guard-collector** (open source): read-only Worker that alerts on Discord or Slack when daily usage is ~10× the prior week. No diagnosis, no fix.
- **Vantage, CostGoat** (commercial): FinOps dashboards and threshold alerts.
- **What users asked for** (HN thread): per-binding hard caps on by default; anomaly detection scoped to the service, at hourly granularity; a kill-switch Worker; a circuit breaker on alarm state.

**Gap:** detection per resource (which Worker, Durable Object class, D1 query or queue), an explanation of _why_, and a _targeted_ fix that doesn't take down the whole product. Nobody does all three.

## 3. Data we can read (to verify with GraphQL introspection once we have a token)

- GraphQL Analytics API: `https://api.cloudflare.com/client/v4/graphql`, token with **Account Analytics Read**.
  - Workers invocations (per script): requests, errors, CPU time. Dataset `workersInvocationsAdaptive`; field names to verify.
  - Durable Objects: `durableObjectsInvocationsAdaptiveGroups` (requests), `durableObjectsPeriodicGroups` (cpuTime, memory), `durableObjectsStorageGroups` (storedBytes), `durableObjectsSubrequestsAdaptiveGroups`. **Alarm counts and rows read or written not confirmed** — check by introspection.
  - D1: `d1AnalyticsAdaptiveGroups` (readQueries, rowsRead per database), `d1QueriesAdaptiveGroups` (per-query rows read and returned, so we can see the rows-read to rows-returned ratio). 90 days retained on Free, max 32 days per query (verified 26 Nov, see FINDINGS.md).
  - Queues and R2 operations: datasets exist; fields to verify.
- Billing: usage and cost per product per day (Billing Read). The API endpoint details conflict in the docs; verify.

## 4. Fixes we can apply remotely (all behind an Approve button)

| Fix                                         | API                                                                                     | For                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Pause queue delivery                        | `PATCH /accounts/{id}/queues/{queue_id}` with `settings.delivery_paused: true`          | Queue loops                                    |
| Delete R2 event-notification rule           | `DELETE /accounts/{id}/event_notifications/r2/{bucket}/configuration/queues/{queue_id}` | R2 recursion                                   |
| Roll back a Worker to its last good version | Wrangler `rollback`; REST deployments API to verify                                     | Bad deploy, alarm loop introduced by a release |
| Add the missing D1 index                    | D1 query API, run `CREATE INDEX ...` after `EXPLAIN QUERY PLAN`                         | D1 full scans                                  |
| Temporary spend policy for one product      | `POST /accounts/{id}/billing/spend-policies` (`usage_block`)                            | Last resort                                    |
| Disable a route or workers.dev              | Workers routes API                                                                      | Self-fetch recursion, crawler abuse            |

Durable Object alarms can't be deleted from outside the object; the fix there is rollback, or a code patch the agent writes for you to review.

## 5. Proposed scope for the demo

- **Detect** 4 patterns: Durable Object alarm loop, D1 full scan, queue feedback loop, Worker self-recursion. Baseline per resource with a spike score; check hourly, or every 5 minutes in demo mode.
- **Diagnose** with rules first, LLM second. Rules find the resource and the pattern; the LLM writes the incident report (what, since when, projected cost to month end, likely cause in code terms, suggested fix).
- **Act** only after approval (Workflow `waitForEvent` / approval step). Dry-run by default; read-only token works for detection only.
- **Chat**: "Why did my bill jump on Tuesday?", answered from stored incidents and baselines (memory in the agent's SQLite).
- **Demo victim app** in the same repo: a bounded alarm loop, an unindexed D1 query, and a queue that re-sends to itself, each with a hard stop so it can't cost money.

Assignment checklist: LLM (incident reports, chat) ✔ · Workflow (watch → detect → diagnose → approve → act) ✔ · chat UI ✔ · memory (baselines, incidents, chat) ✔

## 6. Open questions

1. Does GraphQL expose Durable Object alarm invocations and row reads/writes per class? If not, use CPU time and storage ops as proxies.
2. How fresh is GraphQL data (minutes?) and the D1 query insights?
3. Do Queues work on the free plan? If they need the $5 Workers Paid plan, the demo may need it.
4. Is there a REST endpoint for Worker rollback (deployments API), or only Wrangler?
5. A safe way to test against the user's real account without risking spend: separate demo account, or strict caps in the victim app.

## Sources

- HN, $34k alarm loop: https://news.ycombinator.com/item?id=47787042
- $10,811 bill: https://aiidelist.com/blog/cloudflare-10811-bill-codex-durable-objects-alarm-loop
- 8 D1/DO cases: https://dev.to/howardzlh/why-cloudflare-bills-spike-8-d1-and-durable-objects-cases-from-2026-288a
- $36k queue loop: https://ppc.land/developer-faces-36-000-cloudflare-bill-after-queue-loop-post-says/
- Worker-Queue loop: https://community.cloudflare.com/t/worker-queue-feedback-loop-generated-5-000-bill-possibly-20-000/900297
- R2 loop: https://community.cloudflare.com/t/pre-invoice-billing-dispute-recursive-r2-event-notification-loop-7-business-days/931162
- D1 cost guide: https://geekflare.com/guides/cloudflare-cost-optimization/
- D1 expensive queries: https://developers.cloudflare.com/d1/observability/find-expensive-queries/
- Spend Management: https://blog.cloudflare.com/spend-management/
- Spend Management changelog: https://developers.cloudflare.com/changelog/post/2026-11-13-spend-management/
- Billable usage: https://developers.cloudflare.com/billing/manage/billable-usage/
- Billable Usage API blog: https://blog.cloudflare.com/billable-usage-api/
- DO analytics: https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/
- Queues pause: https://developers.cloudflare.com/queues/configuration/pause-purge/
- R2 event notifications API: https://developers.cloudflare.com/api/resources/r2/subresources/buckets/subresources/event_notifications/methods/delete
- Worker rollbacks: https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/
- usage-guard-collector: https://raw.githubusercontent.com/HowardZlh/usage-guard-collector/f9809bb41ba54beaa668c5eadb3d33c3875b99f0/README.md
- AI Gateway spend limits: https://blog.cloudflare.com/ai-gateway-spend-limits/
