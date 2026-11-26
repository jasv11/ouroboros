# ouroboros-cf

Find Cloudflare Durable Object alarm loops, D1 full-table scans, queue feedback loops and Workers calling themselves from the terminal, in CI, or from a coding agent over MCP. Part of [Ouroboros](https://github.com/jasv11/ouroboros).

Everything runs on your machine. The token goes from your environment to Cloudflare's API and nowhere else, and nothing changes in your account.

## Scan an account

```sh
export CLOUDFLARE_API_TOKEN=...   # read-only: Account Analytics, Billing, Workers Scripts, Queues, R2
npx ouroboros-cf scan
```

```
My Account: 2 findings (12:09-12:39 UTC)

LOW  Durable Object class Ticker (Worker ouroboros-demo)
  do alarm loop, about $0.0013/hour (estimate)
  alarmsPerHour=666  alarmShare=1  baselineAlarmsPerHour=61  ...
  fix: Deploy version 0735ba66-... of ouroboros-demo to 100% of traffic (rollback from abd5837f-...).
  POST /workers/scripts/ouroboros-demo/deployments  {"strategy":"percentage",...}

MEDIUM  D1 database DB in ouroboros-demo
  d1 full scan, about $0.00082/hour (estimate)
  query=SELECT id FROM items WHERE tag = ?  rowsRead=408000  rowsReturned=816  ...
  fix: Run on D1 database e4f6c13e-...: CREATE INDEX IF NOT EXISTS idx_items_tag ON items(tag);
```

It exits 1 when something is found, so it can run on a schedule in CI. Use `--json` for machine-readable output, `--account <id>` if the token sees several accounts, and `--sensitive` for low thresholds on small test accounts.

## Check code before deploying

```sh
npx ouroboros-cf check .
```

```
src/room.ts:12  alarm-rearm
  alarm() re-arms itself every time it runs, so the object never goes idle even with no work to do.
  fix: Re-arm only while there is work left, e.g. `if (pending > 0) await this.ctx.storage.setAlarm(...)`.
```

| Rule              | Looks for                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| `alarm-rearm`     | `setAlarm()` in `alarm()` outside any condition, or in `onStart()`/the constructor without `getAlarm()` |
| `queue-self-loop` | a Worker that consumes a queue it also produces into (`wrangler.jsonc` or `.toml`)                      |
| `d1-unindexed`    | a query filtering on a column nothing in the project indexes                                            |
| `self-fetch`      | `fetch()` to the Worker's own `workers.dev` name or route                                               |

These checks read text, not types. Treat each warning as a place to look.

## Use it from a coding agent

Claude Code:

```sh
claude mcp add ouroboros -e CLOUDFLARE_API_TOKEN=<read-only token> -- npx -y ouroboros-cf mcp
```

Any other MCP client: run `npx -y ouroboros-cf mcp` (stdio) with `CLOUDFLARE_API_TOKEN` in its environment. The tools are `scan_account` and `check_code`, and both are read-only.

To make Claude Code use them without being asked, copy [`skills/ouroboros`](https://github.com/jasv11/ouroboros/tree/main/skills/ouroboros) into `.claude/skills/` in your project. For Codex or Cursor, add this to `AGENTS.md`:

```md
Before deploying a Cloudflare Worker, run the `check_code` tool from the ouroboros MCP server on the repo root and fix or explain each warning. About 15 minutes after a deploy, run `scan_account` and report any findings with their proposed fix. Never send a fix request yourself.
```

The token is stored in your MCP client's config. Use a read-only one.
