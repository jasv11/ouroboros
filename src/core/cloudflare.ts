// Thin client for the two Cloudflare APIs Ouroboros reads: GraphQL Analytics
// and REST. The token is only ever put in the Authorization header; it is
// never logged or included in errors.

const API = "https://api.cloudflare.com/client/v4";

export type CfAuth = { accountId: string; token: string };

export class CfError extends Error {}

export async function graphql<T>(
  auth: CfAuth,
  query: string,
  variables: Record<string, unknown>
): Promise<T> {
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${auth.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      query,
      variables: { accountTag: auth.accountId, ...variables }
    })
  });
  if (res.status >= 500) throw outage(res.status, "GraphQL");
  if (!res.ok) throw new CfError(`GraphQL HTTP ${res.status}`);
  const body = (await res.json()) as {
    data?: T;
    errors?: { message: string }[] | null;
  };
  if (body.errors?.length)
    throw new CfError(
      `GraphQL: ${body.errors.map((e) => e.message).join("; ")}`
    );
  if (!body.data) throw new CfError("GraphQL: empty response");
  return body.data;
}

export async function rest<T>(
  auth: CfAuth,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${API}/accounts/${auth.accountId}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${auth.token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    }
  });
  // During outages the API answers 5xx, sometimes with a misleading
  // "Unable to authenticate request". Say what it is instead.
  if (res.status >= 500)
    throw outage(res.status, `${init.method ?? "GET"} ${path}`);
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    result?: T;
    errors?: { message: string }[];
  };
  if (!res.ok || body.success === false) {
    const msg =
      body.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`;
    throw new CfError(`${init.method ?? "GET"} ${path}: ${msg}`);
  }
  return body.result as T;
}

const outage = (status: number, what: string) =>
  new CfError(
    `Cloudflare's API had a server error (HTTP ${status}) on ${what}. This is on Cloudflare's side; try again in a few minutes, or check cloudflarestatus.com.`
  );

export type DoNamespace = {
  id: string;
  name: string;
  script: string | null;
  class: string | null;
};
export type Script = { id: string };
export type Binding = {
  type: string;
  name: string;
  id?: string;
  database_id?: string;
  queue_name?: string;
};
export type Deployment = {
  id: string;
  created_on: string;
  versions: { version_id: string; percentage: number }[];
};

export const listDoNamespaces = (a: CfAuth) =>
  rest<DoNamespace[]>(a, "/workers/durable_objects/namespaces");
export const listScripts = (a: CfAuth) => rest<Script[]>(a, "/workers/scripts");
export const scriptBindings = async (a: CfAuth, script: string) =>
  (
    await rest<{ bindings?: Binding[] }>(
      a,
      `/workers/scripts/${encodeURIComponent(script)}/settings`
    )
  ).bindings ?? [];
export const listDeployments = async (a: CfAuth, script: string) =>
  (
    await rest<{ deployments: Deployment[] }>(
      a,
      `/workers/scripts/${encodeURIComponent(script)}/deployments`
    )
  ).deployments;

export type Queue = {
  queue_id: string;
  queue_name: string;
  producers?: { type: string; script?: string }[];
  consumers?: { type: string; script?: string; service?: string }[];
};

export const listQueues = (a: CfAuth) => rest<Queue[]>(a, "/queues");
export const workersSubdomain = async (a: CfAuth) =>
  (await rest<{ subdomain: string }>(a, "/workers/subdomain")).subdomain;
export const listWorkerDomains = (a: CfAuth) =>
  rest<{ hostname: string; service: string }[]>(a, "/workers/domains");

export type Account = { id: string; name: string };

/** Accounts the token can see. Works for both user and account tokens. */
export async function accountsForToken(token: string): Promise<Account[]> {
  const res = await fetch(`${API}/accounts?per_page=50`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    result?: Account[];
  };
  if (!res.ok || !body.success)
    throw new CfError("Cloudflare rejected the token.");
  return (body.result ?? []).map((a) => ({ id: a.id, name: a.name }));
}
