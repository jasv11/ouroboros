import { useEffect, useRef, useState } from "react";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import { Button, Surface, Text } from "@cloudflare/kumo";
import {
  PaperPlaneRightIcon,
  StopIcon,
  TrashIcon
} from "@phosphor-icons/react";
import { Streamdown } from "streamdown";
import type { Chat } from "../chat";
import { Label, primaryButton } from "./parts";
import { textOf, visitorId, type Workspace } from "./lib";

export function ChatPanel({
  workspace,
  action
}: {
  workspace: Workspace;
  action?: React.ReactNode;
}) {
  const [visitor] = useState(visitorId);
  const [input, setInput] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const agent = useAgent<Chat>({
    agent: "Chat",
    name: `${workspace.monitor}--${visitor}`
  });
  const { messages, sendMessage, clearHistory, stop, status } = useAgentChat({
    agent
  });
  const busy = status === "streaming" || status === "submitted";

  // Braces matter: some browsers return a Promise from scrollIntoView, and
  // React would call a returned value as the effect's cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function send() {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    sendMessage({ role: "user", parts: [{ type: "text", text }] });
  }

  return (
    <section className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <Label>Ask about this account</Label>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            shape="square"
            icon={<TrashIcon size={14} />}
            onClick={clearHistory}
            aria-label="Clear chat"
          />
          {action}
        </div>
      </div>
      <Surface className="flex-1 min-h-0 rounded-md ring-1 ring-kumo-line flex flex-col">
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 && (
            <Text size="sm" variant="secondary">
              Questions about this account's incidents, for example: "What is
              costing the most right now?" or "Why is this queue looping?"
            </Text>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={
                m.role === "user" ? "flex justify-end" : "flex justify-start"
              }
            >
              <div
                className={`max-w-[90%] rounded-md px-3 py-2 text-sm ${
                  m.role === "user"
                    ? "bg-accent text-white"
                    : "explain bg-kumo-recessed text-kumo-default"
                }`}
              >
                {m.role === "user" ? (
                  textOf(m)
                ) : (
                  <Streamdown>{textOf(m)}</Streamdown>
                )}
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>
        <form
          className="flex gap-2 p-3 border-t border-dashed border-kumo-line"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input
            className="flex-1 rounded-md px-3 py-2 text-sm bg-kumo-base text-kumo-default ring ring-kumo-line outline-none"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question"
            aria-label="Message"
            maxLength={1000}
          />
          {busy ? (
            <Button
              variant="secondary"
              shape="square"
              icon={<StopIcon size={16} />}
              onClick={stop}
              aria-label="Stop"
            />
          ) : (
            <button type="submit" className={primaryButton} aria-label="Send">
              <PaperPlaneRightIcon size={16} />
            </button>
          )}
        </form>
      </Surface>
    </section>
  );
}
