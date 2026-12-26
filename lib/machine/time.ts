/** Clock helpers for sessions and Gold market hours, done in each city's own time zone. */

/** The local weekday (0 = Sunday) and minutes after midnight of a moment in a time zone. */
export function localParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { day, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

export const toMinutes = (hhmm: string) => {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return hours * 60 + minutes;
};

/** Is a session (start-end in its own city time, may pass midnight) open now? */
export function sessionOpen(session: { tz: string; start: string; end: string }, now = new Date()) {
  const { day, minutes } = localParts(now, session.tz);
  if (day === 0 || day === 6) return false;
  const start = toMinutes(session.start);
  const end = toMinutes(session.end);
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

export type MarketHours = { tz: string; open_day: number; open_time: string; close_day: number; close_time: string; break_start: string; break_end: string };

/** Open, closed for the weekend, or in the daily break, by the weekly schedule. */
export function marketState(hours: MarketHours, now = new Date()): "open" | "closed" | "break" {
  const { day, minutes } = localParts(now, hours.tz);
  const week = day * 1440 + minutes;
  const open = hours.open_day * 1440 + toMinutes(hours.open_time);
  const close = hours.close_day * 1440 + toMinutes(hours.close_time);
  const inWeek = open <= close ? week >= open && week < close : week >= open || week < close;
  if (!inWeek) return "closed";
  if (hours.break_start && hours.break_end) {
    const start = toMinutes(hours.break_start);
    const end = toMinutes(hours.break_end);
    const inBreak = start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
    if (inBreak) return "break";
  }
  return "open";
}

/** "14:05" in a time zone. */
export const clock = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);

/** The UTC moment of today's hh:mm in a city time zone (for showing a session start in other zones). */
export function todayAt(hhmm: string, timeZone: string, now = new Date()) {
  const target = toMinutes(hhmm);
  const { minutes } = localParts(now, timeZone);
  return new Date(now.getTime() + (target - minutes) * 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
}

/** Date and time in two zones, e.g. "26 Dec, 15:30 Mogadishu · 07:30 New York". */
export function twoZones(iso: string | Date, zones: [string, string], locale = "en") {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const city = (zone: string) => zone.split("/").pop()?.replace(/_/g, " ") ?? zone;
  const day = new Intl.DateTimeFormat(locale === "ar" ? "ar" : locale === "so" ? "so-SO" : "en-GB", { timeZone: zones[0], day: "numeric", month: "short" }).format(date);
  return `${day}, ${clock(date, zones[0])} ${city(zones[0])} · ${clock(date, zones[1])} ${city(zones[1])}`;
}


/** Find the next open/close transition using each session's IANA timezone (DST-aware). */
export function nextSessionChange(session: { tz: string; start: string; end: string }, now = new Date()) {
  const currentlyOpen = sessionOpen(session, now);
  const step = 5 * 60_000;
  for (let offset = step; offset <= 8 * 86_400_000; offset += step) {
    const candidate = new Date(now.getTime() + offset);
    if (sessionOpen(session, candidate) !== currentlyOpen) {
      return { at: candidate, opens: !currentlyOpen };
    }
  }
  return null;
}

/** Format a compact countdown from a target instant. */
export function countdown(target: Date, now = new Date()) {
  const seconds = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days > 0 ? `${days}d ${hours}h ${minutes}m` : hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}
