import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkCode, type Warning } from "../../src/core/check.ts";
import { readProject } from "./files.ts";
import { serveMcp } from "./mcp.ts";
import { scan, type ScanResult } from "./scan.ts";

const VERSION = "0.1.0";

const HELP = `ouroboros-cf ${VERSION}: catch Cloudflare code that loops on your bill

Usage:
  ouroboros-cf scan [--account <id>] [--sensitive] [--json]
      Check the last hour of usage for Durable Object alarm loops, D1
      full-table scans, queue feedback loops and Workers calling themselves.
      Needs CLOUDFLARE_API_TOKEN (read-only is enough).
      Exits 1 if anything is found.

  ouroboros-cf check [dir] [--json]
      Look for loop patterns in source before you deploy. Exits 1 on warnings.

  ouroboros-cf mcp
      Run as a local MCP server (stdio) with scan_account and check_code.

Create a read-only token: Account Analytics, Billing, Workers Scripts,
Queues and R2 Storage, all Read.
`;

async function main(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      account: { type: "string" },
      sensitive: { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" }
    }
  });
  const [command, dir] = positionals;

  if (values.version) return void console.log(VERSION);
  if (values.help || !command) return void console.log(HELP);

  if (command === "mcp") return serveMcp(VERSION);

  if (command === "check") {
    const warnings = checkCode(await readProject(resolve(dir ?? ".")));
    console.log(
      values.json ? JSON.stringify(warnings, null, 2) : formatWarnings(warnings)
    );
    process.exitCode = warnings.length ? 1 : 0;
    return;
  }

  if (command === "scan") {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!token)
      throw new Error("Set CLOUDFLARE_API_TOKEN to a read-only API token.");
    const r = await scan({
      token,
      accountId: values.account ?? process.env.CLOUDFLARE_ACCOUNT_ID,
      sensitive: values.sensitive
    });
    console.log(values.json ? JSON.stringify(r, null, 2) : formatScan(r));
    process.exitCode = r.findings.length ? 1 : 0;
    return;
  }

  throw new Error(`Unknown command "${command}". Run ouroboros-cf --help.`);
}

function formatScan(r: ScanResult) {
  const window = `${r.window.since.slice(11, 16)}-${r.window.until.slice(11, 16)} UTC`;
  const lines = [
    `${r.account.name}: ${r.findings.length || "no"} findings (${window})`
  ];
  for (const f of r.findings) {
    lines.push(
      "",
      `${f.severity.toUpperCase()}  ${f.resource}`,
      `  ${f.pattern.replaceAll("_", " ")}, about $${f.costPerHour.toPrecision(2)}/hour (estimate)`,
      `  ${Object.entries(f.evidence)
        .map(([k, v]) => `${k}=${v}`)
        .join("  ")}`,
      `  fix: ${f.request?.summary ?? f.fix.note}`
    );
    if (f.request)
      lines.push(`  ${f.request.method} ${f.request.path}  ${f.request.body}`);
  }
  return lines.join("\n");
}

function formatWarnings(ws: Warning[]) {
  if (ws.length === 0) return "No loop patterns found.";
  return ws
    .map(
      (w) => `${w.file}:${w.line}  ${w.rule}\n  ${w.message}\n  fix: ${w.fix}`
    )
    .join("\n\n");
}

main(process.argv.slice(2)).catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 2;
});
