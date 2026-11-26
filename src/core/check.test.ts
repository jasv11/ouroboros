import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCode } from "./check.ts";

const rules = (files: { path: string; text: string }[]) =>
  checkCode(files).map((w) => `${w.rule}:${w.line}`);

test("flags setAlarm() in onStart without a getAlarm() check", () => {
  const text = `export class Room extends DurableObject {
  async onStart() {
    await this.ctx.storage.setAlarm(Date.now() + 1000);
  }
}`;
  const [w] = checkCode([{ path: "src/room.ts", text }]);
  assert.equal(w.rule, "alarm-rearm");
  assert.equal(w.line, 3);
  assert.match(w.message, /onStart\(\)/);
});

test("flags alarm() re-arming outside any condition", () => {
  const text = `async alarm() {
  const n = await this.count();
  if (n > 900) return;
  await this.ctx.storage.setAlarm(Date.now() + 1000);
}
status() { return this.ctx.storage.getAlarm(); }`;
  assert.deepEqual(rules([{ path: "a.ts", text }]), ["alarm-rearm:4"]);
});

test("accepts an alarm that re-arms only inside a condition", () => {
  const text = `async alarm() {
  if (this.pending > 0) {
    await this.ctx.storage.setAlarm(Date.now() + 1000);
  }
}`;
  assert.deepEqual(rules([{ path: "a.ts", text }]), []);
});

test("flags a Worker that consumes and produces the same queue", () => {
  const text = `{
  // comments are fine
  "name": "jobs",
  "queues": {
    "producers": [{ "binding": "Q", "queue": "work" }],
    "consumers": [{ "queue": "work" }],
  }
}`;
  assert.deepEqual(rules([{ path: "wrangler.jsonc", text }]), [
    "queue-self-loop:5"
  ]);
});

test("reads queues from wrangler.toml too", () => {
  const text = `name = "jobs"
[[queues.producers]]
binding = "Q"
queue = "work"

[[queues.consumers]]
queue = "work"
`;
  assert.equal(
    checkCode([{ path: "wrangler.toml", text }])[0]?.rule,
    "queue-self-loop"
  );
});

test("flags a D1 query on a column the migrations don't index", () => {
  const migration = `CREATE TABLE items (id INTEGER PRIMARY KEY, tag TEXT, owner TEXT);
CREATE INDEX idx_items_owner ON items(owner);`;
  const code = `const a = await db.prepare("SELECT id FROM items WHERE tag = ?").bind(t).all();
const b = await db.prepare("SELECT id FROM items WHERE owner = ?").bind(o).all();
const c = await db.prepare("SELECT tag FROM items WHERE id = ?").bind(i).first();`;
  const ws = checkCode([
    { path: "migrations/0001.sql", text: migration },
    { path: "src/index.ts", text: code }
  ]);
  assert.deepEqual(
    ws.map((w) => `${w.rule}:${w.line}`),
    ["d1-unindexed:1"]
  );
  assert.match(
    ws[0].fix,
    /CREATE INDEX IF NOT EXISTS idx_items_tag ON items\(tag\)/
  );
});

test("reads tables created in code, and treats primary keys as indexed", () => {
  const code = `await db.exec("CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, tag TEXT)");
await db.prepare("SELECT tag FROM items WHERE id = ?").first();
await db.prepare("SELECT id FROM items WHERE tag = ?").all();`;
  assert.deepEqual(rules([{ path: "src/index.ts", text: code }]), [
    "d1-unindexed:3"
  ]);
});

test("skips the D1 check when the table's schema isn't in the project", () => {
  const code = `db.prepare("SELECT id FROM items WHERE tag = ?")`;
  assert.deepEqual(rules([{ path: "src/index.ts", text: code }]), []);
});

test("flags fetch() to the Worker's own workers.dev address", () => {
  const files = [
    { path: "wrangler.jsonc", text: `{ "name": "api" }` },
    {
      path: "src/index.ts",
      text: `await fetch("https://api.someone.workers.dev/next");\nawait fetch("https://example.com");`
    }
  ];
  assert.deepEqual(rules(files), ["self-fetch:1"]);
});
