import { useState } from "react";
import { Button, Text } from "@cloudflare/kumo";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { useAgent } from "agents/react";
import type { Monitor } from "./monitor";
import { ChatPanel } from "./ui/ChatPanel";
import { Connect } from "./ui/Connect";
import { Incidents } from "./ui/Incidents";
import { DEMO, errorText, prefs, tokens, workspace as saved } from "./ui/lib";
import type { Workspace } from "./ui/lib";

export default function App() {
  const [workspace, setWorkspace] = useState<Workspace>(saved.load);
  const [connecting, setConnecting] = useState(false);

  function open(w: Workspace) {
    saved.save(w);
    setWorkspace(w);
    setConnecting(false);
  }

  return (
    <div className="flex flex-col h-screen bg-kumo-elevated">
      <header className="px-5 py-3 bg-kumo-base border-b border-kumo-line">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-kumo-default">
              Ouroboros
            </h1>
            <Text size="xs" variant="secondary">
              {workspace.monitor === DEMO.monitor
                ? "Live demo: a test account with two planted bugs"
                : `Watching ${workspace.name}`}
            </Text>
          </div>
          <div className="flex items-center gap-2">
            {workspace.monitor === DEMO.monitor ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setConnecting(true)}
              >
                Watch your own account
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => open(DEMO)}
                >
                  Live demo
                </Button>
                <Disconnect workspace={workspace} onDone={() => open(DEMO)} />
              </>
            )}
            <a
              className="text-sm text-kumo-subtle underline"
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

      {connecting ? (
        <main className="flex-1 overflow-y-auto p-4">
          <Connect onConnected={open} onCancel={() => setConnecting(false)} />
        </main>
      ) : (
        <main
          key={workspace.monitor}
          className="flex-1 min-h-0 max-w-6xl w-full mx-auto grid grid-cols-1 md:grid-cols-2 gap-4 p-4"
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
    <Button
      variant="secondary"
      size="sm"
      onClick={disconnect}
      title={error ?? "Delete this account's incidents and forget the token"}
    >
      Disconnect
    </Button>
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
