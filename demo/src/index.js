// Ouroboros demo victim. Four real bug patterns, each capped so the demo can
// never cost money (it also runs on a Workers Free account, where hitting a
// limit stops things instead of billing).
//
// Bug 1, Durable Object alarm loop (ALARM_BUG=on):
//   alarm() re-arms itself every time it runs, whether or not there is work.
//   The real version of this bug cost $34,895 in 8 days. The good version
//   (ALARM_BUG=off) does its one job and doesn't re-arm.
//   Hard stop: at most MAX_ALARMS alarm runs per run, then it stops.
//
// Bug 2, D1 full-table scan:
//   SELECT ... WHERE tag = ? with no index on tag, so each call reads every
//   row. Hard stop: runs only for SCAN_MINUTES after /start-scan, at most
//   SCANS_PER_MINUTE queries a minute.
//
// Bug 3, queue feedback loop:
//   The queue consumer sends every message it handles back into the same
//   queue. Hard stop: each message chain ends after MAX_QUEUE_HOPS, and
//   nothing is re-sent after RUN_MINUTES.
//
// Bug 4, Worker calling itself:
//   /hop fetches its own URL, which fetches it again. Hard stop: chains are
//   SELF_HOPS deep, SELF_CHAINS start per minute, and only for RUN_MINUTES.
//
// Routes (all need the x-demo-key header):
//   POST /start-alarms   start bug 1
//   POST /start-scan     start bug 2
//   POST /start-queue    start bug 3
//   POST /start-self     start bug 4
//   POST /stop           stop everything now
//   GET  /status         counters
import { DurableObject } from "cloudflare:workers";

const MAX_ALARMS = 900; // ~15 minutes at one alarm a second
const ALARM_GAP_MS = 1_000;
const SEED_ROWS = 2_000;
const SCAN_MINUTES = 20;
const SCANS_PER_MINUTE = 20; // 20 x 2,000 rows = 40,000 rows read a minute
const RUN_MINUTES = 20; // bugs 3 and 4
const QUEUE_CHAINS = 3;
const MAX_QUEUE_HOPS = 300; // at most 900 messages per run
const SELF_CHAINS = 10;
const SELF_HOPS = 10; // at most 100 self-calls a minute

export class Ticker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, n INTEGER)"
    );
  }

  get(name) {
    return (
      this.ctx.storage.sql
        .exec("SELECT n FROM counters WHERE name = ?", name)
        .toArray()[0]?.n ?? 0
    );
  }

  set(name, n) {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO counters (name, n) VALUES (?, ?)",
      name,
      n
    );
  }

  async startAlarms() {
    this.set("alarms", 0);
    this.set("stopped", 0);
    await this.ctx.storage.setAlarm(Date.now() + ALARM_GAP_MS);
    return { started: true, bug: this.env.ALARM_BUG };
  }

  async alarm() {
    const n = this.get("alarms") + 1;
    this.set("alarms", n);
    // The "job" this alarm exists for: tiny, done once.
    if (this.env.ALARM_BUG !== "on") return; // good version: no re-arm

    // BUG: re-arm unconditionally. The fix is to re-arm only while there is
    // work left (and to check getAlarm() before calling setAlarm()).
    if (n >= MAX_ALARMS || this.get("stopped")) return; // demo hard stop
    await this.ctx.storage.setAlarm(Date.now() + ALARM_GAP_MS);
  }

  async stop() {
    this.set("stopped", 1);
    await this.ctx.storage.deleteAlarm();
    return { stopped: true };
  }

  async status() {
    return {
      alarms: this.get("alarms"),
      maxAlarms: MAX_ALARMS,
      alarmPending: (await this.ctx.storage.getAlarm()) !== null,
      bug: this.env.ALARM_BUG
    };
  }
}

async function seed(db) {
  await db.exec(
    "CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, tag TEXT)"
  );
  await db.exec(
    "CREATE TABLE IF NOT EXISTS demo_state (k TEXT PRIMARY KEY, v INTEGER)"
  );
  const { c } = await db.prepare("SELECT COUNT(*) AS c FROM items").first();
  for (let i = c; i < SEED_ROWS; i += 100) {
    const stmts = [];
    for (let j = i; j < Math.min(i + 100, SEED_ROWS); j++) {
      stmts.push(
        db
          .prepare("INSERT INTO items (tag) VALUES (?)")
          .bind(j % 500 === 0 ? "needle" : "hay")
      );
    }
    await db.batch(stmts);
  }
}

async function getState(db, k) {
  const row = await db
    .prepare("SELECT v FROM demo_state WHERE k = ?")
    .bind(k)
    .first()
    .catch(() => null);
  return row?.v ?? 0;
}

async function setState(db, k, v) {
  await db
    .prepare("INSERT OR REPLACE INTO demo_state (k, v) VALUES (?, ?)")
    .bind(k, v)
    .run();
}

const scanUntil = (db) => getState(db, "scan_until");
const active = async (db, k) => Date.now() < (await getState(db, k));

// Bug 4: each hop calls the Worker's own URL for the next one.
async function startSelfCalls(env) {
  if (!(await active(env.DB, "self_until"))) return;
  const origin = await getState(env.DB, "self_origin");
  await Promise.all(
    Array.from({ length: SELF_CHAINS }, () =>
      fetch(`${origin}/hop?n=0`, { headers: { "x-demo-key": env.DEMO_KEY } })
        .then((r) => r.body?.cancel())
        .catch(() => {})
    )
  );
}

async function runScans(env) {
  if (Date.now() > (await scanUntil(env.DB))) return 0;
  for (let i = 0; i < SCANS_PER_MINUTE; i++) {
    // BUG: no index on tag, so this reads all 2,000 rows to return 4.
    await env.DB.prepare("SELECT id FROM items WHERE tag = ?")
      .bind("needle")
      .all();
  }
  return SCANS_PER_MINUTE;
}

export default {
  async fetch(request, env, ctx) {
    if (!env.DEMO_KEY || request.headers.get("x-demo-key") !== env.DEMO_KEY) {
      return new Response("not found", { status: 404 });
    }
    const url = new URL(request.url);
    const ticker = env.TICKER.get(env.TICKER.idFromName("ticker"));
    const post = request.method === "POST";

    if (post && url.pathname === "/start-alarms")
      return Response.json(await ticker.startAlarms());
    if (post && url.pathname === "/start-scan") {
      await seed(env.DB);
      const until = Date.now() + SCAN_MINUTES * 60_000;
      await env.DB.prepare(
        "INSERT OR REPLACE INTO demo_state (k, v) VALUES ('scan_until', ?)"
      )
        .bind(until)
        .run();
      return Response.json({
        started: true,
        until: new Date(until).toISOString()
      });
    }
    if (post && url.pathname === "/start-queue") {
      await seed(env.DB);
      await setState(env.DB, "queue_until", Date.now() + RUN_MINUTES * 60_000);
      await env.LOOP.sendBatch(
        Array.from({ length: QUEUE_CHAINS }, () => ({ body: { hop: 0 } }))
      );
      return Response.json({ started: true });
    }
    if (post && url.pathname === "/start-self") {
      await seed(env.DB);
      await setState(env.DB, "self_until", Date.now() + RUN_MINUTES * 60_000);
      await setState(env.DB, "self_origin", url.origin);
      ctx.waitUntil(startSelfCalls(env));
      return Response.json({ started: true });
    }
    if (url.pathname === "/hop") {
      const n = Number(url.searchParams.get("n")) || 0;
      // BUG: the Worker calls itself over HTTP instead of calling a function.
      if (n < SELF_HOPS && (await active(env.DB, "self_until"))) {
        const next = await fetch(`${url.origin}/hop?n=${n + 1}`, {
          headers: { "x-demo-key": env.DEMO_KEY }
        });
        await next.body?.cancel();
      }
      return new Response("ok");
    }
    if (post && url.pathname === "/stop") {
      for (const k of ["scan_until", "queue_until", "self_until"])
        await setState(env.DB, k, 0).catch(() => {});
      return Response.json(await ticker.stop());
    }
    if (url.pathname === "/status") {
      const iso = (t) => (t > Date.now() ? new Date(t).toISOString() : null);
      return Response.json({
        ...(await ticker.status()),
        scanActiveUntil: iso(await scanUntil(env.DB)),
        queueActiveUntil: iso(await getState(env.DB, "queue_until")),
        selfActiveUntil: iso(await getState(env.DB, "self_until"))
      });
    }
    return new Response("not found", { status: 404 });
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScans(env));
    ctx.waitUntil(startSelfCalls(env));
  },

  // Bug 3: every message handled sends another one into the same queue.
  async queue(batch, env) {
    const running = await active(env.DB, "queue_until");
    const next = [];
    for (const m of batch.messages) {
      const hop = m.body?.hop ?? 0;
      if (running && hop < MAX_QUEUE_HOPS)
        next.push({ body: { hop: hop + 1 } });
      m.ack();
    }
    if (next.length) await env.LOOP.sendBatch(next);
  }
};
