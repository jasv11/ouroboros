import { useEffect, useState } from "react";
import { Button } from "@cloudflare/kumo";
import {
  ChatCircleIcon,
  MoonIcon,
  SunIcon,
  XIcon
} from "@phosphor-icons/react";
import { useAgent } from "agents/react";
import type { Monitor } from "./monitor";
import { ChatPanel } from "./ui/ChatPanel";
import { Connect } from "./ui/Connect";
import { Incidents } from "./ui/Incidents";
import { Landing } from "./ui/Landing";
import { Logo } from "./ui/Logo";
import { Divider, primaryButton, secondaryButton } from "./ui/parts";
import { errorText, OWN, prefs, tokens, workspace as saved } from "./ui/lib";
import type { Workspace } from "./ui/lib";

type Page = "landing" | "app" | "connect";

const PATHS: Record<Page, string> = {
  landing: "/",
  app: "/app",
  connect: "/app/connect"
};

const pageOf = (path: string): Page =>
  path.startsWith("/app/connect")
    ? "connect"
    : path.startsWith("/app")
      ? "app"
      : "landing";

export default function App() {
  const [page, setPage] = useState<Page>(() => pageOf(location.pathname));
  const [workspace, setWorkspace] = useState<Workspace | null>(saved.load);
  const [ownAccount, setOwnAccount] = useState(false);

  useEffect(() => {
    const onPop = () => setPage(pageOf(location.pathname));
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  // A self-hosted copy can show its own account; the public site doesn't.
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json() as Promise<{ ownAccount?: boolean }>)
      .then((c) => setOwnAccount(Boolean(c.ownAccount)))
      .catch(() => {});
  }, []);

  function go(p: Page) {
    if (location.pathname !== PATHS[p]) history.pushState(null, "", PATHS[p]);
    setPage(p);
    scrollTo(0, 0);
  }

  function open(w: Workspace | null) {
    saved.save(w);
    setWorkspace(w);
    go(w ? "app" : "connect");
  }

  if (page === "landing") {
    return <Landing onConnect={() => go("app")} />;
  }

  // A saved "own account" from before it was hidden no longer opens.
  const usable =
    workspace && (workspace.monitor !== OWN.monitor || ownAccount)
      ? workspace
      : null;
  const current = usable ?? (ownAccount ? OWN : null);
  const connecting = page === "connect" || !current;

  return (
    <div className="flex flex-col h-screen bg-kumo-canvas text-kumo-default">
      <header className="px-5 md:px-8 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                go("landing");
              }}
              className="flex items-center gap-2 font-semibold text-kumo-default"
            >
              <Logo /> Ouroboros
            </a>
            {current && !connecting && (
              <span className="hidden sm:inline font-mono text-xs text-kumo-subtle truncate">
                / {current.name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {current && !connecting && current.monitor !== OWN.monitor && (
              <Disconnect workspace={current} onDone={() => open(null)} />
            )}
            {!connecting && (
              <button className={secondaryButton} onClick={() => go("connect")}>
                {current ? "Switch account" : "Connect"}
              </button>
            )}
            <a
              className="hidden sm:inline text-sm text-kumo-subtle hover:text-kumo-default"
              href="https://github.com/jasv11/ouroboros"
              target="_blank"
              rel="noreferrer"
            >
              Source
            </a>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <Divider />

      {connecting ? (
        <main className="flex-1 overflow-y-auto px-5 py-6">
          <Connect
            onConnected={open}
            onCancel={() => (current ? go("app") : go("landing"))}
            cancelLabel={current ? "Back to the account" : "Back"}
          />
        </main>
      ) : (
        <AccountView key={current.monitor} workspace={current} />
      )}
    </div>
  );
}

function AccountView({ workspace }: { workspace: Workspace }) {
  const [chat, setChat] = useState(false);
  return (
    <>
      <main className="flex-1 min-h-0 max-w-6xl w-full mx-auto px-5 md:px-8 py-6 flex flex-col">
        <Incidents workspace={workspace} />
      </main>

      {chat ? (
        <aside className="fixed inset-y-0 right-0 z-20 w-full sm:w-[400px] bg-kumo-canvas ring-1 ring-kumo-line flex flex-col p-4">
          <ChatPanel
            workspace={workspace}
            action={
              <button
                className={secondaryButton}
                onClick={() => setChat(false)}
                aria-label="Close chat"
              >
                <XIcon size={14} />
              </button>
            }
          />
        </aside>
      ) : (
        <button
          className={`${primaryButton} fixed bottom-5 right-5 z-20 shadow-lg`}
          onClick={() => setChat(true)}
        >
          <ChatCircleIcon size={16} /> Ask about this account
        </button>
      )}
    </>
  );
}

function Disconnect({
  workspace,
  onDone
}: {
  workspace: Workspace;
  onDone: () => void;
}) {
  const monitor = useAgent<Monitor>({
    agent: "Monitor",
    name: workspace.monitor
  });
  const [error, setError] = useState<string | null>(null);

  async function disconnect() {
    const token = tokens.get(workspace.monitor);
    try {
      if (token) await monitor.stub.disconnect({ token });
    } catch (e) {
      setError(errorText(e));
      return;
    }
    tokens.forget(workspace.monitor);
    onDone();
  }

  return (
    <button
      className={secondaryButton}
      onClick={disconnect}
      title={error ?? "Delete this account's incidents and forget the token"}
    >
      Disconnect
    </button>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.getAttribute("data-mode") === "dark"
  );
  function toggle() {
    const mode = dark ? "light" : "dark";
    setDark(!dark);
    document.documentElement.setAttribute("data-mode", mode);
    document.documentElement.style.colorScheme = mode;
    prefs.set("theme", mode);
  }
  return (
    <Button
      variant="secondary"
      shape="square"
      icon={dark ? <SunIcon size={16} /> : <MoonIcon size={16} />}
      onClick={toggle}
      aria-label="Toggle theme"
    />
  );
}
