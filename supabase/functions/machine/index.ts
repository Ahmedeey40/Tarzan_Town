// The XAUUSD Trading Machine engine, as a Supabase Edge Function.
// pg_cron calls it every minute ({"task": "tick"}) with the secret from Vault; the function checks the secret's hash.
// It never trades: it only analyses, backtests and (in the next phase) sends signals.
import { loadSettings, heartbeat, log, serviceDb, strategyParams } from "./lib/db.ts";
import { ENGINE_VERSION, failJob, nextJob, workOn } from "./lib/jobs.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Wall-clock budget per call (the platform allows 150 s; cron calls come every 60 s). */
const WALL_MS = 45_000;
/** CPU spent in the engine per call (the platform limit is 2 s of CPU per request). */
const CPU_MS = 900;

async function tick() {
  const db = serviceDb();
  const started = Date.now();
  const { engine, controls } = await loadSettings(db);
  const result: Record<string, unknown> = { version: ENGINE_VERSION };
  if (!controls.backtesting) {
    result.backtester = "off";
    return result;
  }
  const { data: locked } = await db.rpc("machine_lock", { p_name: "backtester", p_seconds: 90 });
  if (locked !== true) {
    result.backtester = "busy";
    return result;
  }
  try {
    await heartbeat(db, "backtester", "ok", { version: ENGINE_VERSION });
    const params = await strategyParams(db);
    let worked = 0;
    while (Date.now() - started < WALL_MS - 8000) {
      const job = await nextJob(db);
      if (!job) break;
      try {
        const more = await workOn(db, job, { deadline: started + WALL_MS, cpuMs: CPU_MS }, { settings: engine, params });
        worked++;
        if (more) break; // the budget is used; continue next minute
      } catch (error) {
        await failJob(db, job, error);
        break;
      }
    }
    result.backtester = worked ? "worked" : "idle";
  } finally {
    await db.rpc("machine_unlock", { p_name: "backtester" });
  }
  return result;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ ok: false }, 405);
  const secret = request.headers.get("x-machine-secret") ?? "";
  const db = serviceDb();
  const { data: ok } = await db.rpc("machine_cron_ok", { p_secret: secret });
  if (ok !== true) return json({ ok: false }, 401);
  const body = (await request.json().catch(() => ({}))) as { task?: string };
  try {
    if (body.task === "tick") return json({ ok: true, ...(await tick()) });
    return json({ ok: false, error: "unknown task" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await log(db, "engine", "error", message).catch(() => {});
    return json({ ok: false, error: message }, 500);
  }
});
