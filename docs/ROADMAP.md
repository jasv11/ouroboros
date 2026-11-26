# Roadmap

## Done

- Verified which GraphQL Analytics fields are usable, and how far behind they run (`FINDINGS.md`).
- Connect your own account from the browser with a read-only token (the account ID comes from the token).
- Detectors for Durable Object alarm loops and D1 full-table scans, with per-resource baselines and cost estimates.
- An incident Workflow that explains with Llama 3.3 and waits for a decision; approved fixes run as dry runs unless write access is given, and are checked on later scans.
- Web UI with incidents and approvals, plus a chat about stored incidents.
- A demo Worker with both bugs behind hard stops.

## Next

1. **Queue feedback loops.** Find a Worker that consumes and produces the same queue (from its bindings), with write volume rising and no backlog drain. Fix: pause delivery (`PATCH /queues/{id}` with `delivery_paused`).
2. **Worker self-recursion.** Find subrequests to the Worker's own hostname (`workersSubrequestsAdaptiveGroups.hostname`). Fix: roll back.
3. **CLI and MCP server.** `npx ouroboros-cf scan`, and a local MCP server with `scan_account`, `explain_incident` and `propose_fix` for coding agents. The token stays on your machine. Plus `check_code` for static checks before deploy (`setAlarm()` without `getAlarm()`, a consumer sending to its own queue, a Worker fetching its own route).

## Later, if there's a need

- R2 event-notification recursion (a Worker writing to the bucket that triggers it).
- Run a proposed code fix against a copy of the resource before suggesting it.
