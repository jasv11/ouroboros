/** The Monitor that watches the deployment's own account (DEMO or self-hosted). */
export const OWN_MONITOR = "default";

const MONITOR = /^(default|[0-9a-f]{32})$/;
const CHAT = /^(default|[0-9a-f]{32})--[0-9a-f]{32}$/;

export const isMonitorName = (name: string) => MONITOR.test(name);
export const isChatName = (name: string) => CHAT.test(name);

/** The Monitor a chat belongs to: chat names are `<monitor>--<visitor>`. */
export const monitorOfChat = (name: string) => name.split("--")[0];

/**
 * Monitor name for a connected account: an HMAC of the account ID, so it
 * can't be guessed from the ID alone. Whoever holds the token is shown it.
 */
export async function monitorName(secret: string, accountId: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`monitor:${accountId}`)
  );
  return [...new Uint8Array(mac).slice(0, 16)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Pre-filled "create token" link with read-only permissions. */
export function readOnlyTokenUrl() {
  const permissions = [
    "account_analytics",
    "billing",
    "workers_scripts",
    "queues",
    "workers_r2"
  ].map((key) => ({ key, type: "read" }));
  const q = new URLSearchParams({
    to: "/:account/api-tokens",
    permissionGroupKeys: JSON.stringify(permissions),
    name: "Ouroboros (read-only)"
  });
  return `https://dash.cloudflare.com/?${q}`;
}
