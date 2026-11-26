---
name: ouroboros
description: Check Cloudflare Worker code for runaway-cost loops before deploying, and scan the account for live ones after. Use when writing or changing Durable Object alarms, D1 queries, Queues consumers or Worker fetch calls, before running `wrangler deploy`, or when someone asks why their Cloudflare bill or usage jumped.
---

# Ouroboros

Needs the `ouroboros` MCP server (`npx -y ouroboros-cf mcp`) with a read-only `CLOUDFLARE_API_TOKEN` in its env. Both tools only read; nothing here changes the account.

## Before deploying a Worker

Run `check_code` on the project root. It looks for:

- `alarm-rearm`: `setAlarm()` in `alarm()` outside any condition, or in `onStart()`/the constructor without `getAlarm()` first.
- `queue-self-loop`: the Worker consumes a queue it also produces into.
- `d1-unindexed`: a D1 query filtering on a column no migration indexes.
- `self-fetch`: `fetch()` to the Worker's own address.

Fix what you can before deploying, or tell the user why a warning doesn't apply. These are heuristics, so read the code at each line before changing it.

## After deploying, or when usage looks wrong

Wait about 15 minutes after the deploy (analytics lag), then run `scan_account`. For each finding, tell the user:

1. which resource and pattern, with the evidence numbers as given;
2. the estimated cost per hour, saying it's an estimate;
3. the proposed fix, including the exact API request in `request`.

Don't send that request yourself. Suggest it and let the user decide. For every pattern the lasting fix is a code change (`notes` describes it). A rollback or a paused queue only stops the current loop.
