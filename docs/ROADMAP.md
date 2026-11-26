# Roadmap

## Done

- Verified which GraphQL Analytics fields are usable, and how far behind they run (`FINDINGS.md`).
- Connect your own account from the browser with a read-only token (the account ID comes from the token).
- Detectors for Durable Object alarm loops, D1 full-table scans, queue feedback loops and Workers calling themselves, with per-resource baselines and cost estimates.
- An incident Workflow that explains with Llama 3.3 and waits for a decision; approved fixes run as dry runs unless write access is given, and are checked on later scans.
- Web UI with incidents and approvals, plus a chat about stored incidents.
- A demo Worker with all four bugs behind hard stops.
- `ouroboros-cf`: `scan` and `check` from the terminal, plus a local MCP server and a Claude Code skill.

## Next

1. **Publish `ouroboros-cf` to npm.**

## Later, if there's a need

- R2 event-notification recursion (a Worker writing to the bucket that triggers it).
- Run a proposed code fix against a copy of the resource before suggesting it.
