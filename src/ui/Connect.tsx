import { useState } from "react";
import { Surface, Text } from "@cloudflare/kumo";
import { primaryButton, secondaryButton } from "./parts";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { readOnlyTokenUrl } from "../core/ids";
import { errorText, tokens, type Workspace } from "./lib";

type Account = { name: string; monitor: string };

type Props = {
  onConnected: (w: Workspace) => void;
  onCancel: () => void;
  cancelLabel: string;
};

export function Connect({ onConnected, onCancel, cancelLabel }: Props) {
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(false);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() })
      });
      const body = (await res.json()) as {
        accounts?: Account[];
        error?: string;
      };
      if (!res.ok || !body.accounts) throw new Error(body.error ?? "Failed.");
      if (body.accounts.length === 1) choose(body.accounts[0]);
      else setAccounts(body.accounts);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function choose(a: Account) {
    tokens.save(a.monitor, token.trim(), remember);
    onConnected({ monitor: a.monitor, name: a.name });
  }

  return (
    <Surface className="max-w-xl mx-auto mt-8 rounded-md p-6 ring-1 ring-kumo-line space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-kumo-default">
          Watch your own account
        </h2>
        <Text size="sm" variant="secondary">
          Ouroboros only needs a read-only API token. It finds your account from
          the token, so there's nothing else to type.
        </Text>
      </div>

      <ol className="list-decimal pl-5 space-y-3 text-sm text-kumo-default">
        <li>
          <a
            className="inline-flex items-center gap-1 underline"
            href={readOnlyTokenUrl()}
            target="_blank"
            rel="noreferrer"
          >
            Create a read-only token
            <ArrowSquareOutIcon size={14} />
          </a>{" "}
          <span className="text-kumo-subtle">
            The link fills in the permissions: Account Analytics, Billing,
            Workers Scripts, Queues and R2, all Read. Check them, then create
            the token.
          </span>
        </li>
        <li>
          Paste it here:
          <input
            type="password"
            className="mt-1 w-full rounded-md px-3 py-2 text-sm bg-kumo-base text-kumo-default ring ring-kumo-line outline-none"
            placeholder="Read-only API token"
            aria-label="Read-only API token"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <label className="mt-2 flex items-center gap-2 text-kumo-subtle">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            Remember it on this device (otherwise only for this tab)
          </label>
        </li>
      </ol>

      {accounts ? (
        <div className="space-y-2">
          <Text size="sm">
            This token can see more than one account. Pick one:
          </Text>
          {accounts.map((a) => (
            <button
              key={a.monitor}
              className={`${secondaryButton} w-full !justify-start`}
              onClick={() => choose(a)}
            >
              {a.name}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            className={primaryButton}
            onClick={submit}
            disabled={busy || token.trim().length < 20}
          >
            {busy ? "Checking..." : "Connect"}
          </button>
          <button className={secondaryButton} onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      )}
      {error && <Text size="sm">{error}</Text>}

      <Text size="xs" variant="secondary">
        The token stays in your browser. It's sent with each scan, used for that
        request and not stored on the server. Scans run while this page is open,
        and no fix runs without your approval.
      </Text>
    </Surface>
  );
}
