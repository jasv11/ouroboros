import { getAgentByName, routeAgentRequest } from "agents";
import { accountsForToken } from "./core/cloudflare.ts";
import {
  isChatName,
  isMonitorName,
  monitorName,
  monitorOfChat,
  OWN_MONITOR
} from "./core/ids.ts";

export { Monitor } from "./monitor.ts";
export { Chat } from "./chat.ts";
export { IncidentWorkflow } from "./workflows.ts";

const AGENT_PATH = /^\/agents\/(monitor|chat)\/([^/]+)/;

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/connect" && request.method === "POST") {
      return connect(request, env);
    }
    if (url.pathname === "/api/config") {
      return Response.json({ ownAccount: showOwnAccount(env) });
    }

    // Only names we hand out, so random paths can't create agents.
    const m = AGENT_PATH.exec(url.pathname);
    if (m) {
      const ok = m[1] === "monitor" ? isMonitorName(m[2]) : isChatName(m[2]);
      // The deployment's own account ("default") is private unless shown on purpose.
      const own = monitorOfName(m[1], m[2]) === OWN_MONITOR;
      if (!ok || (own && !showOwnAccount(env)))
        return new Response("Not found", { status: 404 });
    }

    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  },

  // The agents set no alarms of their own, so Ouroboros can't become the
  // kind of loop it looks for. The cron only covers this deployment's account,
  // and only when the UI shows it: results nobody can see aren't worth a scan.
  async scheduled(_controller: ScheduledController, env: Env) {
    if (!showOwnAccount(env)) return;
    const monitor = await getAgentByName(env.Monitor, "default");
    await monitor.scheduledScan();
  }
} satisfies ExportedHandler<Env>;

/**
 * Exchanges a read-only token for the monitor names of the accounts it can
 * see. The token is used for this one call and not stored.
 */
async function connect(request: Request, env: Env) {
  const secret = env.MONITOR_SECRET;
  if (!secret) {
    return error("Connecting accounts is turned off on this deployment.", 503);
  }
  const body = (await request.json().catch(() => null)) as {
    token?: unknown;
  } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) {
    return error("That doesn't look like a Cloudflare API token.");
  }

  let accounts;
  try {
    accounts = await accountsForToken(token);
  } catch {
    return error("Cloudflare didn't accept this token.");
  }
  if (accounts.length === 0) return error("This token can't see any account.");

  return Response.json({
    accounts: await Promise.all(
      accounts.map(async (a) => ({
        name: a.name,
        monitor: await monitorName(secret, a.id)
      }))
    )
  });
}

const showOwnAccount = (env: Env) => String(env.SHOW_OWN_ACCOUNT) === "true";

const monitorOfName = (kind: string, name: string) =>
  kind === "monitor" ? name : monitorOfChat(name);

const error = (message: string, status = 400) =>
  Response.json({ error: message }, { status });
