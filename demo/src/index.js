// Ouroboros demo victim. Two real bug patterns, each capped so the demo can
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
// Routes (all need the x-demo-key header):
//   POST /start-alarms   start bug 1
//   POST /start-scan     start bug 2
//   POST /stop           stop both now
//   GET  /status         counters
import { DurableObject } from "cloudflare:workers";

const MAX_ALARMS = 900; // ~15 minutes at one alarm a second
const ALARM_GAP_MS = 1_000;
const SEED_ROWS = 2_000;
const SCAN_MINUTES = 20;
const SCANS_PER_MINUTE = 20; // 20 x 2,000 rows = 40,000 rows read a minute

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

async function scanUntil(db) {
  const row = await db
    .prepare("SELECT v FROM demo_state WHERE k = 'scan_until'")
    .first()
    .catch(() => null);
  return row?.v ?? 0;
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
  async fetch(request, env) {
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
    if (post && url.pathname === "/stop") {
      await env.DB.prepare(
        "INSERT OR REPLACE INTO demo_state (k, v) VALUES ('scan_until', 0)"
      )
        .run()
        .catch(() => {});
      return Response.json(await ticker.stop());
    }
    if (url.pathname === "/status") {
      const until = await scanUntil(env.DB);
      return Response.json({
        ...(await ticker.status()),
        scanActiveUntil:
          until > Date.now() ? new Date(until).toISOString() : null
      });
    }
    return new Response("not found", { status: 404 });
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScans(env));
  }
};
