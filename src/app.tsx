import { useEffect, useState } from "react";
import { Button } from "@cloudflare/kumo";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { useAgent } from "agents/react";
import type { Monitor } from "./monitor";
import { ChatPanel } from "./ui/ChatPanel";
import { Connect } from "./ui/Connect";
import { Incidents } from "./ui/Incidents";
import { Landing } from "./ui/Landing";
import { Logo } from "./ui/Logo";
import { Divider, primaryButton, secondaryButton } from "./ui/parts";
import { DEMO, errorText, prefs, tokens, workspace as saved } from "./ui/lib";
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
  const [workspace, setWorkspace] = useState<Workspace>(saved.load);

  useEffect(() => {
    const onPop = () => setPage(pageOf(location.pathname));
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  function go(p: Page) {
    if (location.pathname !== PATHS[p]) history.pushState(null, "", PATHS[p]);
    setPage(p);
    scrollTo(0, 0);
  }

  function open(w: Workspace) {
    saved.save(w);
    setWorkspace(w);
    go("app");
  }

  if (page === "landing") {
    return (
      <Landing onOpenDemo={() => open(DEMO)} onConnect={() => go("connect")} />
    );
  }

  const connecting = page === "connect";

  return (
    <div className="flex flex-col h-screen bg-kumo-canvas text-kumo-default">
      <header className="px-5 md:px-8 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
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
            <div className="mt-0.5 font-mono text-xs text-kumo-subtle truncate">
              {workspace.monitor === DEMO.monitor
                ? "Live demo: a test account with four planted bugs"
                : `Watching ${workspace.name}`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {workspace.monitor === DEMO.monitor ? (
              <button className={primaryButton} onClick={() => go("connect")}>
                Watch your own account
              </button>
            ) : (
              <>
                <button className={secondaryButton} onClick={() => open(DEMO)}>
                  Live demo
                </button>
                <Disconnect workspace={workspace} onDone={() => open(DEMO)} />
              </>
            )}
            <a
              className="text-sm text-kumo-subtle hover:text-kumo-default"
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
        <main className="flex-1 overflow-y-auto p-4">
          <Connect onConnected={open} onCancel={() => go("app")} />
        </main>
      ) : (
        <main
          key={workspace.monitor}
          className="flex-1 min-h-0 max-w-6xl w-full mx-auto grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-6 px-5 md:px-8 py-6"
        >
          <Incidents workspace={workspace} />
          <ChatPanel workspace={workspace} />
        </main>
      )}
    </div>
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
