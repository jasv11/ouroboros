// Turns a proposed Fix into one concrete Cloudflare API request, and runs it
// only when asked. The caller (IncidentWorkflow) runs it after the user approves,
// and only with a separate write token. Without that token the request is
// returned as a dry run so the user can see exactly what would be sent.
import { listDeployments, rest, type CfAuth } from "./cloudflare.ts";
import type { Fix } from "./types.ts";

// body is the exact JSON string that is (or would be) sent.
export type FixRequest = {
  method: "POST" | "PATCH";
  path: string;
  body: string;
  summary: string;
};

// Fill in the rollback target: the version that served traffic before the
// current one. Read-only; uses the default token.
export async function prepareFix(auth: CfAuth, fix: Fix): Promise<Fix> {
  if (fix.kind !== "rollback_worker") return fix;
  const deployments = await listDeployments(auth, fix.script);
  const current =
    deployments[0]?.versions.find((v) => v.percentage === 100)?.version_id ??
    null;
  const previous =
    deployments
      .slice(1)
      .map((d) => d.versions.find((v) => v.percentage === 100)?.version_id)
      .find((v) => v && v !== current) ?? null;
  return {
    ...fix,
    fromVersion: current,
    toVersion: previous,
    note: previous
      ? fix.note
      : `${fix.note} No earlier version was found to roll back to, so the fix is a code change.`
  };
}

export function fixRequest(fix: Fix): FixRequest | null {
  switch (fix.kind) {
    case "rollback_worker":
      if (!fix.toVersion) return null;
      return {
        method: "POST",
        path: `/workers/scripts/${encodeURIComponent(fix.script)}/deployments`,
        body: JSON.stringify({
          strategy: "percentage",
          versions: [{ version_id: fix.toVersion, percentage: 100 }]
        }),
        summary: `Deploy version ${fix.toVersion} of ${fix.script} to 100% of traffic (rollback from ${fix.fromVersion ?? "current"}).`
      };
    case "create_index":
      return {
        method: "POST",
        path: `/d1/database/${encodeURIComponent(fix.databaseId)}/query`,
        body: JSON.stringify({ sql: fix.sql }),
        summary: `Run on D1 database ${fix.databaseId}: ${fix.sql}`
      };
    case "pause_queue":
      return {
        method: "PATCH",
        path: `/queues/${encodeURIComponent(fix.queueId)}`,
        body: JSON.stringify({
          queue_name: fix.queueName,
          settings: { delivery_paused: true }
        }),
        summary: `Pause message delivery on queue ${fix.queueName}.`
      };
    case "none":
      return null;
  }
}

// One flat shape (not a union) so Workflows can serialize it as a step result.
export type FixResult = {
  status: "dry_run" | "applied" | "failed" | "not_possible";
  request: FixRequest | null;
  reason: string | null; // why nothing was changed (dry_run, not_possible)
  error: string | null; // the API error (failed)
};

export async function applyFix(
  fix: Fix,
  writeAuth: CfAuth | null
): Promise<FixResult> {
  const req = fixRequest(fix);
  if (!req)
    return {
      status: "not_possible",
      request: null,
      reason: fix.note,
      error: null
    };
  if (!writeAuth) {
    return {
      status: "dry_run",
      request: req,
      reason:
        "No FIX_API_TOKEN is set, so nothing was changed. This is the request Ouroboros would send.",
      error: null
    };
  }
  try {
    await rest(writeAuth, req.path, { method: req.method, body: req.body });
    return { status: "applied", request: req, reason: null, error: null };
  } catch (e) {
    return {
      status: "failed",
      request: req,
      reason: null,
      error: e instanceof Error ? e.message : String(e)
    };
  }
}
