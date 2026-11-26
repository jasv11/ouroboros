// Static checks for the loop patterns Ouroboros watches for, run on source
// before it's deployed. They're heuristics: they read text, not types, so
// they point at places to look rather than prove a bug.
import { filteredColumns } from "./detect.ts";

export type SourceFile = { path: string; text: string };

export type Warning = {
  rule: "alarm-rearm" | "queue-self-loop" | "d1-unindexed" | "self-fetch";
  file: string;
  line: number;
  message: string;
  fix: string;
};

export function checkCode(files: SourceFile[]): Warning[] {
  const code = files.filter((f) => /\.(m?[jt]sx?)$/.test(f.path));
  const configs = files.flatMap((f) => {
    const c = parseConfig(f);
    return c ? [{ file: f.path, ...c }] : [];
  });
  const sql = files.filter((f) => f.path.endsWith(".sql"));
  return [
    ...code.flatMap(alarmRearm),
    ...configs.flatMap(queueSelfLoop),
    ...unindexedQueries(code, sql),
    ...selfFetch(code, configs)
  ];
}

/**
 * setAlarm() that runs every time: in alarm() outside any `if`, or in
 * onStart()/the constructor (which run on every wake) without getAlarm().
 */
function alarmRearm(f: SourceFile): Warning[] {
  const out: Warning[] = [];
  for (const m of f.text.matchAll(/\.setAlarm\s*\(/g)) {
    const ctx = methodAt(f.text, m.index);
    if (!ctx) continue;
    const body = f.text.slice(ctx.bodyStart, m.index);
    const onWake = ctx.name === "onStart" || ctx.name === "constructor";
    if (onWake && /\bgetAlarm\s*\(/.test(body)) continue;
    if (ctx.name === "alarm" && ctx.guarded) continue;
    if (!onWake && ctx.name !== "alarm") continue;
    out.push({
      rule: "alarm-rearm",
      file: f.path,
      line: lineOf(f.text, m.index),
      message: onWake
        ? `setAlarm() in ${ctx.name}() runs on every wake-up and nothing checks getAlarm() first. This is the pattern behind the $34,895 alarm loop.`
        : "alarm() re-arms itself every time it runs, so the object never goes idle even with no work to do.",
      fix: onWake
        ? "Only set an alarm when `await this.ctx.storage.getAlarm()` returns null."
        : "Re-arm only while there is work left, e.g. `if (pending > 0) await this.ctx.storage.setAlarm(...)`."
    });
  }
  return out;
}

/** A Worker that consumes a queue and also produces into it. */
function queueSelfLoop(c: Config & { file: string }): Warning[] {
  const produced = new Set(c.producers);
  return c.consumers
    .filter((q) => produced.has(q))
    .map((q) => ({
      rule: "queue-self-loop" as const,
      file: c.file,
      line: lineOf(c.text, c.text.indexOf(q)),
      message: `This Worker both consumes and produces "${q}". If the consumer sends what it reads back to the queue, every message makes another one.`,
      fix: "Send follow-up work to a different queue, or make sure the consumer can't re-send the message it is handling."
    }));
}

/** Queries filtering on columns the migrations never index. */
function unindexedQueries(code: SourceFile[], sql: SourceFile[]): Warning[] {
  // Tables can be created by migrations or by code (db.exec("CREATE TABLE ...")).
  const schema = [...sql, ...code].map((f) => f.text).join("\n");
  const tables = new Set(
    [
      ...schema.matchAll(
        /create\s+table\s+(?:if\s+not\s+exists\s+)?["`[]?(\w+)/gi
      )
    ].map((m) => m[1].toLowerCase())
  );
  const indexed = indexedColumns(schema);
  const out: Warning[] = [];

  for (const f of code) {
    for (const m of f.text.matchAll(/(["'`])(\s*select\b[^"'`]*)\1/gi)) {
      const q = filteredColumns(m[2]);
      if (!q || !tables.has(q.table.toLowerCase())) continue;
      const first = `${q.table}.${q.columns[0]}`.toLowerCase();
      if (indexed.has(first)) continue;
      out.push({
        rule: "d1-unindexed",
        file: f.path,
        line: lineOf(f.text, m.index),
        message: `This query filters ${q.table} on ${q.columns.join(", ")}, which nothing in the project indexes. D1 reads the whole table for each call and bills every row read.`,
        fix: `Add an index (in a migration): CREATE INDEX IF NOT EXISTS idx_${q.table}_${q.columns.join("_")} ON ${q.table}(${q.columns.join(", ")});`
      });
    }
  }
  return out;
}

/** fetch() to the Worker's own workers.dev name or route. */
function selfFetch(
  code: SourceFile[],
  configs: (Config & { file: string })[]
): Warning[] {
  const hosts = configs.flatMap((c) => [
    ...(c.name ? [`${c.name}.`] : []),
    ...c.routes
  ]);
  if (hosts.length === 0) return [];
  const out: Warning[] = [];
  for (const f of code) {
    for (const m of f.text.matchAll(
      /fetch\s*\(\s*[`'"]https?:\/\/([^/`'"]+)/g
    )) {
      const host = m[1];
      const own = hosts.some((h) =>
        h.endsWith(".")
          ? host.startsWith(h) && host.endsWith(".workers.dev")
          : host === h
      );
      if (!own) continue;
      out.push({
        rule: "self-fetch",
        file: f.path,
        line: lineOf(f.text, m.index),
        message: `fetch() to ${host}, which looks like this Worker's own address. A request that triggers itself can recurse.`,
        fix: "Call the code directly, or use a Service Binding to a different Worker, with a depth limit."
      });
    }
  }
  return out;
}

type Config = {
  text: string;
  name: string | null;
  producers: string[];
  consumers: string[];
  routes: string[];
};

/** Reads the parts of wrangler.jsonc/json/toml these checks need. */
export function parseConfig(f: SourceFile): Config | null {
  const base = f.path.split("/").pop() ?? "";
  if (/^wrangler\.jsonc?$/.test(base)) {
    let c: {
      name?: string;
      queues?: {
        producers?: { queue: string }[];
        consumers?: { queue: string }[];
      };
      routes?: (string | { pattern: string })[];
      route?: string | { pattern: string };
    };
    try {
      c = JSON.parse(stripJsonComments(f.text));
    } catch {
      return null;
    }
    const routes = [...(c.routes ?? []), ...(c.route ? [c.route] : [])].map(
      (r) => (typeof r === "string" ? r : r.pattern)
    );
    return {
      text: f.text,
      name: c.name ?? null,
      producers: (c.queues?.producers ?? []).map((p) => p.queue),
      consumers: (c.queues?.consumers ?? []).map((p) => p.queue),
      routes: routes.map(hostOf)
    };
  }
  if (base === "wrangler.toml") {
    const section = (name: string) =>
      [...f.text.matchAll(new RegExp(`\\[\\[${name}\\]\\]([^[]*)`, "g"))]
        .map((m) => /queue\s*=\s*"([^"]+)"/.exec(m[1])?.[1])
        .filter((q): q is string => Boolean(q));
    return {
      text: f.text,
      name: /^name\s*=\s*"([^"]+)"/m.exec(f.text)?.[1] ?? null,
      producers: section("queues\\.producers"),
      consumers: section("queues\\.consumers"),
      routes: [...f.text.matchAll(/pattern\s*=\s*"([^"]+)"/g)].map((m) =>
        hostOf(m[1])
      )
    };
  }
  return null;
}

function indexedColumns(schema: string) {
  const out = new Set<string>();
  for (const m of schema.matchAll(
    /create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?\S+\s+on\s+["`[]?(\w+)["`\]]?\s*\(\s*["`[]?(\w+)/gi
  )) {
    out.add(`${m[1]}.${m[2]}`.toLowerCase());
  }
  for (const t of schema.matchAll(
    /create\s+table\s+(?:if\s+not\s+exists\s+)?["`[]?(\w+)["`\]]?\s*\(([\s\S]*?)\)\s*(?:;|["'`])/gi
  )) {
    for (const col of t[2].matchAll(
      /["`[]?(\w+)["`\]]?\s+\w+[^,]*?\b(?:primary\s+key|unique)\b/gi
    )) {
      out.add(`${t[1]}.${col[1]}`.toLowerCase());
    }
  }
  return out;
}

/**
 * The alarm/onStart/constructor method containing `index`, and whether the
 * position is inside an `if`/`else` block within it. Brace counting on raw
 * text: good enough for the shapes these checks look for.
 */
function methodAt(text: string, index: number) {
  const head = /\b(alarm|onStart|constructor)\s*\([^)]*\)\s*(?::[^{]+)?\{/g;
  let found: { name: string; bodyStart: number } | null = null;
  for (const m of text.slice(0, index).matchAll(head)) {
    found = { name: m[1], bodyStart: m.index + m[0].length };
  }
  if (!found) return null;
  const stack: boolean[] = [];
  for (let i = found.bodyStart; i < index; i++) {
    if (text[i] === "{") {
      const before = text.slice(Math.max(found.bodyStart, i - 200), i);
      stack.push(/\b(if\s*\(.*\)|else)\s*$/s.test(before));
    } else if (text[i] === "}") {
      if (stack.length === 0) return null; // the method ended before `index`
      stack.pop();
    }
  }
  return { ...found, guarded: stack.some(Boolean) };
}

const hostOf = (pattern: string) =>
  pattern.replace(/^https?:\/\//, "").split("/")[0];

const lineOf = (text: string, index = 0) =>
  text.slice(0, Math.max(0, index)).split("\n").length;

function stripJsonComments(s: string) {
  let out = "";
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      out += c;
      if (c === "\\") out += s[++i] ?? "";
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "/" && s[i + 1] === "/") {
      while (i < s.length && s[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && s[i + 1] === "*") {
      i += 2;
      while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++;
      i++;
    } else out += c;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}
