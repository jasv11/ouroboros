import { test } from "node:test";
import assert from "node:assert/strict";
import { sseText } from "./sse.ts";

function streamOf(chunks: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const s of chunks) c.enqueue(enc.encode(s));
      c.close();
    }
  });
}

async function collect(chunks: string[]) {
  let out = "";
  for await (const t of sseText(streamOf(chunks))) out += t;
  return out;
}

test("uses each event's text once when it carries both response and delta", async () => {
  const ev = (t: string) =>
    `data: ${JSON.stringify({ response: t, choices: [{ delta: { content: t } }] })}\n\n`;
  assert.equal(
    await collect([ev("There"), ev(" are"), ev(" 2"), "data: [DONE]\n\n"]),
    "There are 2"
  );
});

test("reads delta-only events and events split across network chunks", async () => {
  const ev = `data: ${JSON.stringify({ choices: [{ delta: { content: "hello world" } }] })}\n`;
  assert.equal(
    await collect([ev.slice(0, 20), ev.slice(20), "data: [DONE]\n"]),
    "hello world"
  );
});

test("ignores usage-only events, comments and broken JSON", async () => {
  const chunks = [
    ": keep-alive\n",
    'data: {"response":"ok"}\n',
    'data: {"usage":{"prompt_tokens":3}}\n',
    "data: {not json\n",
    "data: [DONE]\n"
  ];
  assert.equal(await collect(chunks), "ok");
});
