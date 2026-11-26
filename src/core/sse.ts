// Reads text out of a Workers AI streaming response (server-sent events).
//
// Each event is `data: {json}`, ending with `data: [DONE]`. Llama 3.3 on
// Workers AI currently sends the same text twice per event: once as
// `response` and once as `choices[0].delta.content`. Take one, never both.
export async function* sseText(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const text = parseLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (text === null) return;
        if (text) yield text;
      }
    }
    const text = parseLine(buf);
    if (text) yield text;
  } finally {
    reader.releaseLock();
  }
}

// "" for lines with no text, null for the end marker.
export function parseLine(line: string): string | null {
  const l = line.trim();
  if (!l.startsWith("data:")) return "";
  const data = l.slice(5).trim();
  if (data === "[DONE]") return null;
  try {
    const chunk = JSON.parse(data) as {
      response?: unknown;
      choices?: { delta?: { content?: unknown } }[];
    };
    if (typeof chunk.response === "string" && chunk.response)
      return chunk.response;
    const delta = chunk.choices?.[0]?.delta?.content;
    return typeof delta === "string" ? delta : "";
  } catch {
    return "";
  }
}
