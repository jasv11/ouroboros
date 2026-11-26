# Roadmap

## Done

- Verified which GraphQL Analytics fields are usable, and how far behind they run (`FINDINGS.md`).
- Detectors for Durable Object alarm loops and D1 full-table scans, with per-resource baselines and cost estimates.
- Scan and incident Workflows: explain with Llama 3.3, wait for approval, apply or dry-run the fix, check it worked.
- Web UI with incidents and approvals, plus a chat about stored incidents.
- A demo Worker with both bugs behind hard stops.

## Next

1. **Connect your own account.** Paste a read-only token and get your own monitor. The account ID is looked up from the token (`GET /accounts`), so the token is the only input.
2. **Queue feedback loops.** Find a Worker that consumes and produces the same queue (from its bindings), with write volume rising and no backlog drain. Fix: pause delivery (`PATCH /queues/{id}` with `delivery_paused`).
3. **Worker self-recursion.** Find subrequests to the Worker's own hostname (`workersSubrequestsAdaptiveGroups.hostname`). Fix: roll back.
4. **MCP server.** `scan_account`, `explain_incident` and `propose_fix` for coding agents, plus `check_code` for static checks before deploy (`setAlarm()` without `getAlarm()`, a consumer sending to its own queue, a Worker fetching its own route).

## Later, if there's a need

- R2 event-notification recursion (a Worker writing to the bucket that triggers it).
- Run a proposed code fix against a copy of the resource before suggesting it.
