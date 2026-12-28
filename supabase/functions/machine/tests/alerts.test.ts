import { assert, assertEquals } from "./assert.ts";
import { decideAlerts, EMPTY_MEMORY, readMemory, twoZones, type AlertMemory, type HealthIssue, type MarketCondition } from "../lib/alerts.ts";

const MIN = 60_000;
const OPEN = Date.parse("2026-12-27T23:00:00Z"); // Sunday 18:00 New York

/** Run the alert logic once a minute; `at(minute)` gives the machine state of that minute. */
function run(minutes: number, at: (m: number) => { issues?: HealthIssue[]; condition?: MarketCondition; phase?: "open" | "closed" }, start: AlertMemory = EMPTY_MEMORY, marketNotes = false) {
  let memory = start;
  const sent: { minute: number; key: string; text: string }[] = [];
  for (let m = 0; m < minutes; m++) {
    const x = at(m);
    const r = decideAlerts(memory, { phase: x.phase ?? "open", issues: x.issues ?? [], condition: x.condition ?? "normal", now: OPEN + m * MIN, marketNotes });
    memory = readMemory(JSON.parse(JSON.stringify(r.memory))); // stored as JSON in worker_heartbeats.info
    for (const s of r.messages) sent.push({ minute: m, key: s.state_key, text: s.text });
  }
  return { sent, memory };
}

Deno.test("the old 5-minute WARNING/RECOVERED flood is gone", () => {
  // The scanner looked offline 3-4 minutes after every scan: bad in minutes 3 and 4 of every 5.
  const { sent } = run(240, (m) => ({ issues: m % 5 >= 3 ? ["scanner_warning"] : [] }));
  assertEquals(sent.length, 0);
});

Deno.test("a real outage gives one warning and one recovered message", () => {
  const { sent } = run(120, (m) => ({ issues: m >= 30 && m < 50 ? ["market_data_warning"] : [] }));
  assertEquals(sent.map((s) => [s.minute, s.key]), [[35, "market_data_warning"], [55, "healthy"]]);
  assert(sent[0].text.includes("Xogta suuqa"));
  assert(sent[0].text.includes("SO /") && sent[0].text.includes("NY"));
  assert(sent[1].text.includes("✅"));
});

Deno.test("short problems under 5 minutes are not announced", () => {
  const { sent } = run(120, (m) => ({ issues: (m >= 20 && m < 24) || (m >= 60 && m < 64) ? ["scanner_warning"] : [] }));
  assertEquals(sent.length, 0);
});

Deno.test("health messages keep at least 15 minutes apart", () => {
  // Down 6 min, up 6 min, again and again: at most one message every 15 minutes.
  const { sent } = run(180, (m) => ({ issues: m >= 20 && Math.floor((m - 20) / 6) % 2 === 0 ? ["scanner_warning"] : [] }));
  for (let i = 1; i < sent.length; i++) assert(sent[i].minute - sent[i - 1].minute >= 15, `gap ${sent[i].minute - sent[i - 1].minute}`);
  assert(sent.length <= 180 / 15);
});

Deno.test("market notes are off by default: the session messages carry the market picture", () => {
  const { sent } = run(240, (m) => ({ condition: m >= 20 && m < 120 ? "heavy" : "range" }));
  assertEquals(sent.length, 0);
});

Deno.test("market notes, when switched on, need 15 minutes and come at most once an hour", () => {
  const flicker = run(240, (m) => ({ condition: m % 10 < 5 ? "heavy" : "normal" }), EMPTY_MEMORY, true);
  assertEquals(flicker.sent.length, 0);
  const steady = run(240, (m) => ({ condition: m >= 20 && m < 50 ? "heavy" : m >= 50 && m < 70 ? "range" : "normal" }), EMPTY_MEMORY, true);
  assertEquals(steady.sent.map((s) => [s.minute, s.key]), [[35, "market:heavy"], [95, "market:normal"]]);
});

Deno.test("no alerts in the first 15 minutes after the open, and the close resets quietly", () => {
  const { sent, memory } = run(30, (m) => ({ issues: m < 14 ? ["market_data_warning", "no_fresh_data"] : [] }));
  assertEquals(sent.length, 0);
  const closed = decideAlerts({ ...memory, health: "scanner_warning" }, { phase: "closed", issues: [], condition: "normal", now: OPEN + 40 * MIN });
  assertEquals(closed.messages.length, 0);
  assertEquals(closed.memory.health, "healthy");
  assertEquals(closed.memory.opened_at, null);
});

Deno.test("missing data does not also send market notes", () => {
  const { sent } = run(120, (m) => ({ issues: m >= 20 ? ["no_fresh_data"] : [], condition: "range" }), EMPTY_MEMORY, true);
  assertEquals(sent.map((s) => [s.minute, s.key]), [[25, "no_fresh_data"]]);
});

Deno.test("times are shown in Somalia and New York time", () => {
  assertEquals(twoZones(Date.parse("2026-12-28T02:40:00Z")), "28 Dec 05:40 SO / 27 Dec 21:40 NY");
});
