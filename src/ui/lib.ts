import type { UIMessage } from "ai";

export function money(n: number) {
  if (!Number.isFinite(n)) return "?";
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n === 0) return "$0";
  return `$${Number(n.toPrecision(2))}`;
}

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export const textOf = (m: UIMessage) =>
  m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : String(e);

// Storage can throw in private windows or with site data blocked; the app
// still works, it just forgets things.
function get(s: () => Storage, k: string) {
  try {
    return s().getItem(k);
  } catch {
    return null;
  }
}
function set(s: () => Storage, k: string, v: string | null) {
  try {
    if (v === null) s().removeItem(k);
    else s().setItem(k, v);
  } catch {
    // not remembered
  }
}
const local = () => localStorage;
const session = () => sessionStorage;

export const prefs = {
  get: (k: string) => get(local, k),
  set: (k: string, v: string | null) => set(local, k, v)
};

export type Workspace = { monitor: string; name: string };

/** This deployment's own account, shown only when the server allows it. */
export const OWN: Workspace = {
  monitor: "default",
  name: "This deployment's account"
};

export const workspace = {
  load(): Workspace | null {
    const raw = get(local, "ouroboros-workspace");
    try {
      const w = raw ? (JSON.parse(raw) as Workspace) : null;
      return w?.monitor ? w : null;
    } catch {
      return null;
    }
  },
  save(w: Workspace | null) {
    set(local, "ouroboros-workspace", w ? JSON.stringify(w) : null);
  }
};

/**
 * The read-only token for a connected account. Kept in this tab only,
 * unless the user asks to remember it on this device.
 */
export const tokens = {
  get: (monitor: string) =>
    get(session, `ouroboros-token:${monitor}`) ??
    get(local, `ouroboros-token:${monitor}`),
  save(monitor: string, token: string, remember: boolean) {
    set(remember ? local : session, `ouroboros-token:${monitor}`, token);
  },
  forget(monitor: string) {
    set(session, `ouroboros-token:${monitor}`, null);
    set(local, `ouroboros-token:${monitor}`, null);
  }
};

export function visitorId() {
  let id = get(local, "ouroboros-visitor");
  if (!id || !/^[0-9a-f]{32}$/.test(id)) {
    id = crypto.randomUUID().replaceAll("-", "");
    set(local, "ouroboros-visitor", id);
  }
  return id;
}
