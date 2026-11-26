import { accountsForToken, type CfAuth } from "../../src/core/cloudflare.ts";
import { collect } from "../../src/core/collect.ts";
import { detect } from "../../src/core/detect.ts";
import { PATTERN_HINT } from "../../src/core/explain.ts";
import { fixRequest, prepareFix } from "../../src/core/fixes.ts";
import {
  DEFAULT_THRESHOLDS,
  DEMO_THRESHOLDS,
  type Finding
} from "../../src/core/types.ts";
import type { FixRequest } from "../../src/core/fixes.ts";

export type ScanResult = {
  account: { id: string; name: string };
  window: { since: string; until: string };
  findings: (Finding & { request: FixRequest | null; notes: string })[];
};

export type ScanOptions = {
  token: string;
  accountId?: string;
  /** Low thresholds, for small test accounts. */
  sensitive?: boolean;
};

export async function scan(o: ScanOptions): Promise<ScanResult> {
  const accounts = await accountsForToken(o.token);
  const account = o.accountId
    ? accounts.find((a) => a.id === o.accountId)
    : accounts.length === 1
      ? accounts[0]
      : undefined;
  if (!account) {
    throw new Error(
      o.accountId
        ? `This token can't see account ${o.accountId}.`
        : `This token can see ${accounts.length} accounts. Pick one with --account (or CLOUDFLARE_ACCOUNT_ID):\n` +
            accounts.map((a) => `  ${a.id}  ${a.name}`).join("\n")
    );
  }

  const auth: CfAuth = { accountId: account.id, token: o.token };
  const snap = await collect(auth, { windowMinutes: o.sensitive ? 30 : 60 });
  const found = detect(
    snap,
    o.sensitive ? DEMO_THRESHOLDS : DEFAULT_THRESHOLDS
  );
  const findings = await Promise.all(
    found.map(async (f) => {
      const fix = await prepareFix(auth, f.fix).catch(() => f.fix);
      return {
        ...f,
        fix,
        request: fixRequest(fix),
        notes: PATTERN_HINT[f.pattern]
      };
    })
  );
  return {
    account,
    window: { since: snap.since, until: snap.until },
    findings
  };
}
