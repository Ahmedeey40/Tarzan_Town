// Time zones without a library: the UTC offset of a zone is looked up once per hour with Intl and cached.

const formatters = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();
const HOUR = 3_600_000;

function formatter(zone: string) {
  let format = formatters.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    formatters.set(zone, format);
  }
  return format;
}

/** Offset of the zone from UTC, in minutes, at the given time (exact: offsets change only on whole hours). */
export function offsetMinutes(zone: string, ms: number): number {
  const bucket = Math.floor(ms / HOUR) * HOUR;
  const key = `${zone}|${bucket}`;
  let offset = offsets.get(key);
  if (offset === undefined) {
    const parts: Record<string, string> = {};
    for (const part of formatter(zone).formatToParts(new Date(bucket))) parts[part.type] = part.value;
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    offset = Math.round((local - bucket) / 60_000);
    if (offsets.size > 200_000) offsets.clear();
    offsets.set(key, offset);
  }
  return offset;
}

export interface Local {
  /** Minutes since local midnight. */
  minute: number;
  /** 0 = Sunday. */
  weekday: number;
  /** Local date, YYYY-MM-DD. */
  date: string;
}

export function local(zone: string, ms: number): Local {
  const shifted = new Date(ms + offsetMinutes(zone, ms) * 60_000);
  return {
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
    date: shifted.toISOString().slice(0, 10),
  };
}

export const hhmmToMinutes = (value: string) => {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
};

/** Is a local minute inside [start, end)? Windows may cross midnight. */
export function inWindow(minute: number, start: number, end: number) {
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end;
}

/** "02:00-05:00" -> [120, 300] */
export function parseWindow(value: string): [number, number] {
  const [start, end] = value.split("-");
  return [hhmmToMinutes(start), hhmmToMinutes(end)];
}

/** The gold trading day: it starts at 17:00 New York time, so the day of t + 7 hours in New York. */
export function tradingDay(ms: number) {
  return local("America/New_York", ms + 7 * HOUR).date;
}
