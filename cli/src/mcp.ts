import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolve } from "node:path";
import { z } from "zod";
import { checkCode } from "../../src/core/check.ts";
import { readProject } from "./files.ts";
import { scan } from "./scan.ts";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

/**
 * Local MCP server over stdio. The token comes from the environment of the
 * process the coding agent starts, so it never leaves this machine except
 * to call Cloudflare.
 */
export async function serveMcp(version: string) {
  const server = new McpServer({ name: "ouroboros", version });

  server.registerTool(
    "scan_account",
    {
      title: "Scan Cloudflare account for runaway usage",
      description:
        "Reads the last hour of Cloudflare usage (GraphQL Analytics) and reports Durable Object alarm loops, D1 full-table scans, queue feedback loops and Workers calling themselves: the resource, the evidence, an estimated cost, and a proposed fix as the exact API request. Read-only: it never changes the account. Costs are estimates from list prices.",
      inputSchema: {
        account_id: z
          .string()
          .optional()
          .describe("Only needed if the token can see several accounts."),
        sensitive: z
          .boolean()
          .optional()
          .describe("Use low thresholds, for small test accounts.")
      },
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    async ({ account_id, sensitive }) => {
      const token = process.env.CLOUDFLARE_API_TOKEN;
      if (!token) {
        return text(
          "CLOUDFLARE_API_TOKEN isn't set for the MCP server. Add a read-only token to its env in the MCP client config."
        );
      }
      const r = await scan({
        token,
        accountId: account_id ?? process.env.CLOUDFLARE_ACCOUNT_ID,
        sensitive
      });
      return text(JSON.stringify(r, null, 2));
    }
  );

  server.registerTool(
    "check_code",
    {
      title: "Check Worker code for loop patterns",
      description:
        "Static checks on a project directory before deploying: setAlarm() without getAlarm(), a Worker consuming and producing the same queue, D1 queries on columns no migration indexes, and fetch() to the Worker's own address. Heuristics: each warning is a place to look, with a suggested fix.",
      inputSchema: {
        path: z.string().describe("Project directory, usually the repo root.")
      },
      annotations: { readOnlyHint: true }
    },
    async ({ path }) => {
      const warnings = checkCode(await readProject(resolve(path)));
      return text(
        warnings.length
          ? JSON.stringify(warnings, null, 2)
          : "No loop patterns found."
      );
    }
  );

  await server.connect(new StdioServerTransport());
}
