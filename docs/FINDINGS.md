# Findings

## Phase 0: what Cloudflare's data actually gives us (26 Nov 2026)

Method: GraphQL introspection of `https://api.cloudflare.com/client/v4/graphql` with a read-only account token (Account Analytics, Billing, Workers Metadata, Queues, R2 Storage; all Read), plus REST calls and the Cloudflare docs. The account is new: no Workers, queues, subscriptions or usage yet, and R2 is not enabled. So the answers below come from the schema and the docs. Anything that needs real traffic is marked **unverified**. The probe Worker will settle those.

### Plan limits for the datasets (from `settings`)

All the datasets we need are enabled on the Free plan:

- one query can cover up to 32 days (`maxDuration` 2,764,800 s)
- data goes back 90 days (`notOlderThan` 7,776,000 s)
- up to 10,000 rows per page

The exception is `workersInvocationsScheduled`, where one query covers at most 7 days.

### 1. Durable Objects: alarms and rows per class

- `durableObjectsInvocationsAdaptiveGroups` groups by `scriptName`, `namespaceId`, `objectId`, `name`, `type`, `status` and time buckets down to `datetimeMinute`. It returns `sum{requests, errors, wallTime, responseBodySize}`, CPU and wall-time quantiles, and `max{datetime}`.
- `type` is a free string, not an enum, and the docs don't list its values. If one of its values marks alarm invocations, we can count alarm runs per object directly. **Unverified**: needs one alarm to fire.
- `durableObjectsPeriodicGroups` has `sum{rowsRead, rowsWritten, cpuTime, activeTime, duration, storageReadUnits, storageWriteUnits, storageDeletes, subrequests}` per `namespaceId` and `objectId`. So **rows read and written per class (namespace) and per object are available**. CPU and storage ops don't need to stand in as proxies.
- Storage size: `durableObjectsSqlStorageGroups` gives `max{storedBytes}` per namespace.

### 2. Exact fields

- **Workers** (`workersInvocationsAdaptive`):
  - grouped by: `scriptName`, `scriptVersion`, `eventType`, `status`, `httpResponseStatus`, `usageModel`, `coloCode`, time buckets
  - totals: `sum{requests, errors, subrequests, cpuTimeUs, wallTime, duration, ...}`
  - extremes and percentiles: max, min and quantiles of CPU, wall time and memory
  - no `max{datetime}`
  - `scriptVersion` lets us link a spike to a specific deploy, and then to a rollback target.
- **Worker subrequests** (`workersSubrequestsAdaptiveGroups`): `hostname`, `scriptName` and `sum{subrequests}`. To catch self-recursion, look for a Worker whose subrequests go to its own hostname.
- **Cron runs** (`workersInvocationsScheduled`): raw rows with `cron`, `scheduledDatetime`, `cpuTimeUs` and `status`.
- **D1** (`d1QueriesAdaptiveGroups`):
  - grouped by `databaseId` and **`query`**: the query text is included, as normalized SQL
  - totals: `sum{rowsRead, rowsReturned, rowsWritten, queryDurationMs}`, plus their averages and `count`
  - The ratio rowsRead / rowsReturned per query shows full-table scans directly.
  - `d1AnalyticsAdaptiveGroups` has per-database totals (`readQueries`, `writeQueries`, `rowsRead`, `rowsWritten`).
- **Queues**:
  - `queueMessageOperationsAdaptiveGroups`: grouped by `queueId`, `actionType`, `consumerType` and `outcome`, with `sum{billableOperations, bytes}`, `avg{lagTime, retryCount}` and `count`
  - `queueBacklogAdaptiveGroups`: `avg{messages, bytes}`
  - `queueConsumerMetricsAdaptiveGroups`: `avg{concurrency}`
  - **No dataset links a queue to the Worker that produces into it.** To find a feedback loop, read the bindings: a Worker that both consumes a queue and has a producer binding to the same queue. Pair that with rising write volume on the queue.
- **R2** (`r2OperationsAdaptiveGroups`):
  - grouped by `bucketName`, `actionType`, `objectName`, `responseStatusCode`, `storageClass`
  - totals: `sum{requests, responseBytes, responseObjectSize}`
  - It doesn't say which Worker made the writes. To find a "Worker writes to the bucket that triggers it" loop, use bindings and event notification config. Pair that with the write rate.

### 3. Data freshness

The docs don't state a delay. The schema allows `datetimeMinute` buckets. **Unverified**: to measure it, the probe Worker will log when each request happens, and we'll compare that with when the request shows up in GraphQL.

### 4. Queues on the Free plan

Yes. Workers Free includes 10,000 operations/day, and retention is fixed at 24 hours. The other limits are the same as Paid: 128 KB messages, 100 retries, batch of 100. Sources: https://developers.cloudflare.com/queues/platform/pricing/ and https://developers.cloudflare.com/queues/platform/limits/

For the demo, a queue loop can use up the 10,000/day limit. On Free it then stops instead of billing, which is a natural hard stop. We still add our own cap.

### 5. Worker rollback over REST

Yes, with the Versions and Deployments API (https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/):

- **List deployments:** `GET /accounts/{account_id}/workers/scripts/{script_name}/deployments`. It works with our read-only token ("Workers Metadata Read-Only" is accepted).
- **Roll back:** `POST /accounts/{account_id}/workers/scripts/{script_name}/deployments` with body `{"strategy":"percentage","versions":[{"version_id":"<old>","percentage":100}]}`
  - needs **Workers Scripts Write** (or Workers Editor or Admin)
  - The default token can't do this. That is correct for the safety model: apply-fix needs a separate, narrower write token that the user adds on purpose.
  - Rollback is blocked if bindings changed, for example a deleted or modified D1 or KV, or Durable Object class migrations.
  - You can only roll back to the last 100 versions.

### Other notes

- With this token, `GET /accounts/{id}/workers/scripts`, `/queues` and `/subscriptions` all work.
- `/d1/database` needs D1 Read. We left that out because it may allow reading data. GraphQL gives us `databaseId` without it.
- R2 needs to be enabled in the dashboard before buckets can be listed. Enabling it may ask for a payment method.
- The GraphQL docs say these datasets "should not be used as a measure for usage that Cloudflare uses for billing purposes". So the README and UI must call our numbers **estimates**.

### What this changes in the detectors

- **DO alarm loop:** use invocations per object over time, filtered on the alarm `type` value once we confirm it. Back it up with `rowsWritten` and `cpuTime` per object from periodic groups.
- **D1 full scan:** rowsRead / rowsReturned per `query`, with the SQL text shown in the report.
- **Queue feedback loop:** write rate per queue rising with no backlog drain, plus the binding check for a Worker that produces into the queue it consumes.
- **Worker self-recursion:** subrequests where `hostname` is the Worker's own route or workers.dev subdomain, plus a request-count spike. `scriptVersion` gives the rollback target.

## Probe run results (26 Nov 2026, 10:07–10:22 UTC)

Probe: `probe/` was one Durable Object. It fired 20 alarms, 30 s apart, from 10:07:51 to 10:17:22, and ran one unindexed D1 query per alarm on a 500-row table. Afterwards the Worker and its D1 database were deleted.

1. **Alarm `type` = `"alarm"`.** `durableObjectsInvocationsAdaptiveGroups` groups invocations by `type`. Values we saw: `alarm` for alarm runs and `jsrpc` for RPC calls from the Worker. The other values (fetch, websocket) are not checked yet. By the end of polling, 19 of the 20 alarms had shown up; the last one was still on its way in. **So we can count alarm runs per object directly.** The detector can be literal: many `type=alarm` runs, and close to zero `jsrpc`/fetch invocations.
2. **Delay before data appears:**
   - D1 query data: within 1–2 minutes.
   - Workers invocations: within about 1 minute.
   - Durable Object invocations and periodic data: the first rows took about **9 minutes**. The first alarm was at 10:07:51 and first showed up at 10:16:55. After that, new alarms showed up within about 1–2 minutes. The first delay may come from a brand-new namespace, but we don't know.
   - For detection: poll every 5 minutes in demo mode, and treat the newest ~10 minutes as incomplete.
3. **D1 query text shows up on the Free plan.** Results for our test query:
   - `query: "SELECT id FROM items WHERE tag = ?"`
   - `count 20`
   - `rowsRead 10000`, `rowsReturned 20`

   That's 500 rows read for each row returned, exactly the full-scan signature. The query text is normalized (bound values become `?`), so it's safe to show.

4. **Rows read and written per DO namespace are real numbers.** Over the run, `durableObjectsPeriodicGroups` reported `rowsRead 206, rowsWritten 20, cpuTime 22141` for the probe namespace.

### Surprise: `scriptName` is `__unknown__`

On this account, every Workers and DO analytics row had `scriptName: "__unknown__"` and `scriptTag: "__unknown__"`, and it was still that way 15 minutes later. We don't know whether this is a Free-plan, new-account or delay effect. **The other identifiers work**, and the REST API maps them to names with our read-only token:

- `scriptVersion` (on Workers and DO rows) → `GET /workers/scripts/{name}/versions` gives the script for each version id.
- `namespaceId` (DO rows) → `GET /workers/durable_objects/namespaces` gives `{id, name, script, class, use_sqlite}`.
- `databaseId` (D1 rows) matches the D1 database id. Getting the database name needs D1 Read. Until then, use the id, or match it to the `d1` bindings in the Worker settings below.

So the collector should group by `scriptVersion` or `namespaceId` and look up names over REST. Don't depend on `scriptName`.

### REST calls confirmed with the read-only token

- `GET /workers/scripts` lists scripts.
- `GET /workers/scripts/{name}/settings` returns **all bindings**: D1 ids, DO namespaces, and queue producers and consumers. This answers the queue question: we can detect "consumes and produces the same queue" from bindings.
- `GET /workers/scripts/{name}/deployments` and `/versions` return the rollback candidates.
- `GET /workers/durable_objects/namespaces` maps namespace id to script and class.

### Resolved open questions

All five Phase 0 questions are answered. Not checked: the other DO `type` values (fetch, websocket) and whether `scriptName` fills in on a paid or older account.

### Collector check against live data (26 Nov 2026)

`src/core/collect.ts`, run over 10:00–10:30 UTC, picked up all 20 probe alarms (the last one had arrived by then) and the D1 scan with its SQL. The 500-row seed insert was reported as 544 rows written. **The adaptive datasets are sampled estimates, not exact counts**, which is one more reason the UI says "estimated".

## First deployed end-to-end run (26 Nov 2026)

Both demo bugs were started at 10:58:44 UTC on `ouroboros-demo` (good version deployed first, then the buggy one).

- **DO alarm loop** was caught by the 11:10 scan and named "Durable Object class Ticker (Worker ouroboros-demo)". Alarms were 98% of the class's invocations. The rollback target was correct: version `0735ba66`, the good build, not the buggy `abd5837f`.
- **D1 full scan** was caught by the 11:20 scan: 500 rows read for each row returned. It was named from the Worker's `d1` binding ("DB in ouroboros-demo"), because the token has no D1 Read.
- **New cron triggers start late.** The demo's `* * * * *` cron first ran at 11:08, about 9 minutes after the deploy. With Durable Object data lag, the 10-minute skip and the 5-minute scan interval, expect 10–25 minutes from "bug starts" to "incident shown".
- **Sampled counts, again.** The demo seeded 2,000 rows; GraphQL reported 2,005 inserts.

## Queue and self-call detectors (26 Nov 2026)

- Introspection confirmed `queueMessageOperationsAdaptiveGroups` (`queueId`, `actionType`, `sum{billableOperations}`), `queueBacklogAdaptiveGroups` (`avg{messages}`), `workersSubrequestsAdaptiveGroups` (`scriptName`, `hostname`, `sum{subrequests}`) and `workersInvocationsAdaptive` (`sum{requests, cpuTimeUs}`). All four accept the same `datetime_geq`/`datetime_lt` filter as the other datasets.
- **`scriptName` is filled in now** on Workers invocation and subrequest rows (for example `ouroboros`, `ouroboros-demo`). A few rows still say `__unknown__` with an empty `scriptVersion`. The Durable Object mapping still goes through `namespaceId`.
- Subrequests to Cloudflare's own API show up with `hostname: "api.cloudflare.com"`; some rows have an empty hostname.
- REST: `GET /queues` lists `producers[{type, script}]` and `consumers[{type, script | service}]` (the same fields wrangler reads), so a Worker that consumes its own queue can be found without reading every script's bindings. `GET /workers/subdomain` gives the account's `workers.dev` subdomain. `GET /workers/domains` lists custom domains per service.
- Pausing delivery is `PATCH /queues/{id}` with `{"queue_name": ..., "settings": {"delivery_paused": true}}`, as `wrangler queues pause-delivery` sends it.
- **`actionType` values seen live:** `WriteMessage`, `ReadMessage` and `DeleteMessage`, one billable operation each for small messages. Queue rows took about 5 minutes to appear for a brand-new queue.
- The demo's self-calls showed up within a few minutes as `hostname: "ouroboros-demo.mworks1404.workers.dev"` under `scriptName: "ouroboros-demo"`, so a Worker's own `workers.dev` name is enough to match them.

## Ouroboros ran up its own Durable Object reads (27 Nov – 6 Dec 2026)

The Monitor saves a row in its `scans` table on every five-minute scan, and that table had no index on `at`. Every lookup of the latest scan, the update when a scan finished, the cleanup of old rows and each state push read the whole table, about 9 times per scan. Old rows were deleted after 7 days, so the table grew to about 2,000 rows and then stayed there.

From `durableObjectsPeriodicGroups` for the Monitor namespace, rows read per day:

| Date    | Rows read       | Rows written |
| ------- | --------------- | ------------ |
| 27 Nov  | 851,616         | 2,304        |
| 29 Nov  | 2,510,496       | 2,304        |
| 2 Dec   | 4,998,816       | 2,304        |
| 3–5 Dec | about 5,090,000 | about 2,300  |

Reads grew by about 830,000 a day while writes stayed flat, then levelled off once the 7-day cleanup kicked in. From 2 Dec the account went over the Workers Free limit of 5M Durable Object rows read a day, and Cloudflare blocked Durable Object requests until midnight UTC each day. On the Free plan that means errors, not a bill.

The fix (6 Dec) adds an index on `scans(at)` and on the incident sort columns, and keeps one day of scans. `EXPLAIN QUERY PLAN` went from `SCAN scans` to `SEARCH scans USING INDEX scans_at` for each of those queries. Rows read per 15 minutes went from 57,900 to 67–201 right after the deploy, about 99.7% less.

None of the current detectors would have caught this: it isn't an alarm loop, and Durable Object SQLite queries don't show up per query the way D1 queries do. Rows read that grow every day while rows written stay flat is the signature, and it is visible per namespace in `durableObjectsPeriodicGroups`.
