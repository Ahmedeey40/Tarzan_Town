// Entry chart for Telegram: the last candles, Entry, SL and TP lines, drawn straight into a PNG.
// No canvas or image library is needed inside the Edge Function: pixels, a 5×7 font and zlib (CompressionStream).

export type ChartCandle = { t: number; o: number; h: number; l: number; c: number };
export type ChartLine = { label: string; price: number; color: [number, number, number]; dashed?: boolean };
/** Where the setup was found (machine engine/progress.ts setupMarks, saved with the signal). Times are candle open times. */
export type ChartMarks = {
  /** The trade side (null while a setup check has none yet). */
  side: "BUY" | "SELL" | null;
  /** "tv": the TradingView look (black, position tool from the entry, bos / ChoCh labels). */
  style?: "tv";
  /** The setup's steps, shown in a strip under the chart (met / awaited). */
  checklist?: { label: string; ok: boolean }[];
  /** Times to mark with a vertical line (news releases, the T-10 signal), also in the future part of the chart. */
  events?: { t: number; label: string; kind: "news" | "signal" }[];
  /** A position drawn where it would sit (from / to are times, may be in the future), e.g. NEWS RADAR's T-10 preview. */
  plan?: { from: number; to: number; entry: number; sl: number; tp: number; side: "BUY" | "SELL"; label: string };
  structure?: { kind: "BOS" | "CHOCH"; dir: 1 | -1; price: number; from: number; to: number }[];
  note: string;
  zones: { label: string; top: number; bottom: number; from: number; to: number; dir: 1 | -1 }[];
  levels: { label: string; price: number; from: number; to: number; kind: "liquidity" | "choch" | "break" | "target_liquidity" | "wait"; dashed?: boolean }[];
  points: { label: string; t: number; price: number; kind: "entry" | "sweep" | "pullback"; above: boolean }[];
  series: { label: string; kind: "ema20" | "ema50"; points: [number, number][] }[];
};
export type ChartInput = { title: string; subtitle?: string; candles: ChartCandle[]; lines: ChartLine[]; entryAt?: number; footer?: [string, string]; marks?: ChartMarks | null };

const W = 960, H = 540;
const BG: [number, number, number] = [11, 18, 32];
const GRID: [number, number, number] = [30, 41, 59];
const TEXT: [number, number, number] = [226, 232, 240];
const MUTED: [number, number, number] = [100, 116, 139];
const UP: [number, number, number] = [34, 197, 94];
const DOWN: [number, number, number] = [239, 68, 68];
export const COLORS = { entry: [251, 191, 36] as [number, number, number], sl: [239, 68, 68] as [number, number, number], tp: [52, 211, 153] as [number, number, number] };
type RGB = [number, number, number];
const MARK: Record<string, RGB> = {
  buyZone: [20, 184, 166], sellZone: [244, 63, 94], liquidity: [56, 189, 248], choch: [217, 70, 239], break: [217, 70, 239],
  target_liquidity: [148, 163, 184], ema20: [96, 165, 250], ema50: [192, 132, 252], sweep: [56, 189, 248], pullback: [96, 165, 250],
  buy: [34, 197, 94], sell: [239, 68, 68], note: [125, 211, 252], wait: [249, 115, 22],
};

// 5×7 pixel font: each glyph is 7 rows of 5 bits.
const FONT: Record<string, string> = {
  "0": "01110 10001 10011 10101 11001 10001 01110", "1": "00100 01100 00100 00100 00100 00100 01110",
  "2": "01110 10001 00001 00010 00100 01000 11111", "3": "11110 00001 00001 01110 00001 00001 11110",
  "4": "00010 00110 01010 10010 11111 00010 00010", "5": "11111 10000 11110 00001 00001 10001 01110",
  "6": "00110 01000 10000 11110 10001 10001 01110", "7": "11111 00001 00010 00100 01000 01000 01000",
  "8": "01110 10001 10001 01110 10001 10001 01110", "9": "01110 10001 10001 01111 00001 00010 01100",
  A: "01110 10001 10001 11111 10001 10001 10001", B: "11110 10001 10001 11110 10001 10001 11110",
  C: "01110 10001 10000 10000 10000 10001 01110", D: "11100 10010 10001 10001 10001 10010 11100",
  E: "11111 10000 10000 11110 10000 10000 11111", F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01110 10001 10000 10111 10001 10001 01111", H: "10001 10001 10001 11111 10001 10001 10001",
  I: "01110 00100 00100 00100 00100 00100 01110", J: "00111 00010 00010 00010 00010 10010 01100",
  K: "10001 10010 10100 11000 10100 10010 10001", L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001", N: "10001 10001 11001 10101 10011 10001 10001",
  O: "01110 10001 10001 10001 10001 10001 01110", P: "11110 10001 10001 11110 10000 10000 10000",
  Q: "01110 10001 10001 10001 10101 10010 01101", R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110", T: "11111 00100 00100 00100 00100 00100 00100",
  U: "10001 10001 10001 10001 10001 10001 01110", V: "10001 10001 10001 10001 10001 01010 00100",
  W: "10001 10001 10001 10101 10101 10101 01010", X: "10001 10001 01010 00100 01010 10001 10001",
  Y: "10001 10001 01010 00100 00100 00100 00100", Z: "11111 00001 00010 00100 01000 10000 11111",
  ".": "00000 00000 00000 00000 00000 01100 01100", ":": "00000 01100 01100 00000 01100 01100 00000",
  "-": "00000 00000 00000 11111 00000 00000 00000", "+": "00000 00100 00100 11111 00100 00100 00000",
  "/": "00001 00010 00010 00100 01000 01000 10000", "(": "00010 00100 01000 01000 01000 00100 00010",
  ")": "01000 00100 00010 00010 00010 00100 01000", "·": "00000 00000 00000 01100 01100 00000 00000",
  "&": "01100 10010 10100 01000 10101 10010 01101", "%": "11001 11010 00010 00100 01000 01011 10011",
  " ": "00000 00000 00000 00000 00000 00000 00000",
  ">": "10000 01000 00100 00010 00100 01000 10000", "<": "00001 00010 00100 01000 00100 00010 00001",
  "=": "00000 00000 11111 00000 11111 00000 00000", "?": "01110 10001 00001 00010 00100 00000 00100",
  "!": "00100 00100 00100 00100 00100 00000 00100", "$": "00100 01111 10100 01110 00101 11110 00100",
  ",": "00000 00000 00000 00000 01100 00100 01000", "'": "00100 00100 01000 00000 00000 00000 00000",
};

class Canvas {
  px = new Uint8Array(W * H * 4);
  constructor() { for (let i = 0; i < W * H; i++) this.px.set([...BG, 255], i * 4); }
  dot(x: number, y: number, [r, g, b]: [number, number, number], a = 1) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    this.px[i] = Math.round(this.px[i] * (1 - a) + r * a);
    this.px[i + 1] = Math.round(this.px[i + 1] * (1 - a) + g * a);
    this.px[i + 2] = Math.round(this.px[i + 2] * (1 - a) + b * a);
  }
  rect(x0: number, y0: number, x1: number, y1: number, color: [number, number, number], a = 1) {
    const [xa, xb] = [Math.round(Math.min(x0, x1)), Math.round(Math.max(x0, x1))];
    const [ya, yb] = [Math.round(Math.min(y0, y1)), Math.round(Math.max(y0, y1))];
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) this.dot(x, y, color, a);
  }
  hline(x0: number, x1: number, y: number, color: [number, number, number], dashed = false, thick = 1) {
    for (let x = Math.round(x0); x <= Math.round(x1); x++) if (!dashed || Math.floor(x / 8) % 2 === 0) for (let k = 0; k < thick; k++) this.dot(x, y + k, color);
  }
  vline(x: number, y0: number, y1: number, color: [number, number, number], dashed = false, a = 1) {
    for (let y = Math.round(Math.min(y0, y1)); y <= Math.round(Math.max(y0, y1)); y++) if (!dashed || Math.floor(y / 6) % 2 === 0) this.dot(x, y, color, a);
  }
  line(x0: number, y0: number, x1: number, y1: number, color: [number, number, number], width = 2) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let k = 0; k <= steps; k++) {
      const x = x0 + (x1 - x0) * k / steps, y = y0 + (y1 - y0) * k / steps;
      for (let w = 0; w < width; w++) this.dot(x, y + w, color);
    }
  }
  circle(cx: number, cy: number, r: number, color: [number, number, number]) {
    for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= r + 0.5 && d >= r - 2) this.dot(cx + dx, cy + dy, color);
    }
  }
  /** Filled triangle pointing up (tip at cy) or down. */
  arrow(cx: number, cy: number, size: number, up: boolean, color: [number, number, number]) {
    for (let row = 0; row <= size; row++) {
      const half = row * 0.6;
      const y = up ? cy + row : cy - row;
      for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) this.dot(x, y, color);
    }
  }
  text(s: string, x: number, y: number, color: [number, number, number], scale = 2) {
    let cx = x;
    for (const ch of s.toUpperCase()) {
      const glyph = FONT[ch] ?? FONT[" "];
      glyph.split(" ").forEach((row, r) => [...row].forEach((bit, c) => { if (bit === "1") this.rect(cx + c * scale, y + r * scale, cx + c * scale + scale - 1, y + r * scale + scale - 1, color); }));
      cx += 6 * scale;
    }
    return cx - x;
  }
}

export const textWidth = (s: string, scale = 2) => [...s].length * 6 * scale;

export function drawChart(input: ChartInput): Uint8Array {
  if (input.marks?.style === "tv") return drawTv(input, input.marks);
  const cv = new Canvas();
  const marks = input.marks ?? null;
  const left = 16, right = W - 170, top = marks ? 96 : 78, bottom = H - 40;
  const candles = input.candles;
  const prices = [...candles.flatMap((k) => [k.h, k.l]), ...input.lines.map((l) => l.price),
    ...(marks ? [...marks.levels.map((l) => l.price), ...marks.points.map((p) => p.price)] : [])].filter(Number.isFinite);
  let lo = Math.min(...prices), hi = Math.max(...prices);
  if (!(hi > lo)) { hi = lo + 1; lo -= 1; }
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const y = (p: number) => top + (hi - p) / (hi - lo) * (bottom - top);

  cv.text(input.title, left, 14, TEXT, 3);
  if (input.subtitle) cv.text(input.subtitle, left, 46, MUTED, 2);
  for (let k = 0; k <= 4; k++) cv.hline(left, right, Math.round(top + k * (bottom - top) / 4), GRID);

  const n = Math.max(1, candles.length), step = (right - left) / n, body = Math.max(2, Math.floor(step * 0.62));
  const clipY = (v: number) => Math.max(top, Math.min(bottom, v));
  // x of a time: its candle's centre; before the first candle -> left edge; after the last -> extrapolated, clipped.
  // The candle length is the median spacing (a short session candle or a weekend gap must not distort future times).
  const gaps = candles.slice(1).map((k, i) => k.t - candles[i].t).filter((g) => g > 0).sort((a, b) => a - b);
  let ms = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 60_000;
  if (!Number.isFinite(ms) || ms <= 0) ms = 60_000;
  const xAt = (t: number) => {
    if (!candles.length || t < candles[0].t) return left;
    const last = candles.length - 1;
    if (t > candles[last].t) return Math.min(right, left + step * (last + 0.5 + (t - candles[last].t) / ms));
    let k = 0;
    while (k + 1 < candles.length && candles[k + 1].t <= t) k++;
    return left + step * (k + 0.5);
  };
  // Mark labels never cover each other: a label that would overlap one already drawn moves up or down a row.
  const taken: [number, number, number, number][] = [];
  const label = (s: string, x: number, yy: number, color: RGB) => {
    const w = textWidth(s, 2), lx = Math.max(left, Math.min(right - w - 4, x));
    const free = (ly: number) => !taken.some(([a, b, c, d]) => lx - 3 < c && lx + w + 1 > a && ly - 3 < d && ly + 16 > b);
    let ly = Math.max(top, Math.min(bottom - 16, yy));
    for (const shift of [0, -20, 20, -40, 40, -60, 60, -80, 80]) {
      const tryY = Math.max(top, Math.min(bottom - 16, yy + shift));
      if (free(tryY)) { ly = tryY; break; }
    }
    taken.push([lx - 3, ly - 3, lx + w + 1, ly + 16]);
    cv.rect(lx - 3, ly - 3, lx + w + 1, ly + 16, BG, 0.78);
    cv.text(s, lx, ly, color, 2);
  };
  if (marks) {
    cv.text(marks.note, left, 68, MARK.note, 2);
    for (const z of marks.zones) {
      const color = z.dir === 1 ? MARK.buyZone : MARK.sellZone;
      const x0 = xAt(z.from), x1 = Math.max(x0 + 4, xAt(z.to));
      const ya = clipY(y(z.top)), yb = clipY(y(z.bottom));
      if (yb - ya < 1) continue;
      cv.rect(x0, ya, x1, yb, color, 0.16);
      if (ya > top) cv.hline(x0, x1, ya, color, true);
      if (yb < bottom) cv.hline(x0, x1, yb, color, true);
      label(z.label, x0 + 6, ya + 4, color);
    }
    for (const sr of marks.series) {
      const color = MARK[sr.kind];
      let prev: [number, number] | null = null;
      for (const [t, v] of sr.points) {
        const pt: [number, number] = [xAt(t), y(v)];
        if (prev && pt[1] >= top && pt[1] <= bottom && prev[1] >= top && prev[1] <= bottom) cv.line(prev[0], prev[1], pt[0], pt[1], color, 2);
        prev = pt;
      }
    }
  }
  candles.forEach((k, i) => {
    const cx = left + step * (i + 0.5), color = k.c >= k.o ? UP : DOWN;
    cv.vline(cx, y(k.h), y(k.l), color);
    cv.rect(cx - body / 2, y(Math.max(k.o, k.c)), cx + body / 2, Math.max(y(Math.min(k.o, k.c)), y(Math.max(k.o, k.c)) + 1), color);
  });
  if (input.entryAt !== undefined) {
    const i = candles.findIndex((k) => k.t >= input.entryAt!);
    if (i >= 0) cv.vline(left + step * (i + 0.5), top, bottom, COLORS.entry, true, 0.6);
  }
  if (marks) {
    // The entry (BUY/LONG or SELL/SHORT) first, so its label keeps its place; then the setup's points and levels.
    const points = [...marks.points].sort((a, b) => Number(b.kind === "entry") - Number(a.kind === "entry"));
    // Markers first (their area is kept free of labels), then the labels.
    for (const p of points) {
      const px = xAt(p.t), py = y(p.price);
      if (p.kind === "entry") {
        const up = marks.side === "BUY", tip = up ? py + 6 : py - 6;
        cv.arrow(px, tip, 16, up, up ? MARK.buy : MARK.sell);
        taken.push([px - 11, up ? tip : tip - 16, px + 11, up ? tip + 16 : tip]);
      } else {
        cv.circle(px, py, 7, MARK[p.kind]);
        taken.push([px - 9, py - 9, px + 9, py + 9]);
      }
    }
    for (const p of points) {
      const px = xAt(p.t), py = y(p.price);
      if (p.kind === "entry") {
        const up = marks.side === "BUY", tip = up ? py + 6 : py - 6;
        label(p.label, px - textWidth(p.label, 2) - 14, up ? tip + 20 : tip - 34, up ? MARK.buy : MARK.sell);
      } else {
        label(p.label, px + 12, p.above ? py - 28 : py + 12, MARK[p.kind]);
      }
    }
    for (const lv of marks.levels) {
      const color = MARK[lv.kind], ly = Math.round(y(lv.price));
      if (ly < top || ly > bottom) continue;
      const x0 = xAt(lv.from), x1 = Math.max(x0 + 10, xAt(lv.to));
      cv.hline(x0, x1, ly, color, lv.dashed ?? false, 2);
      label(lv.label, x0, ly - 20, color);
    }
    let lx = right - 4;
    for (const sr of [...marks.series].reverse()) {
      lx -= textWidth(sr.label, 2) + 10;
      cv.text(sr.label, lx, 68, MARK[sr.kind], 2);
    }
  }
  // Lines with their labels on the right; labels never overlap.
  const placed: number[] = [];
  for (const line of [...input.lines].sort((a, b) => b.price - a.price)) {
    const ly = Math.round(y(line.price));
    cv.hline(left, right, ly, line.color, line.dashed ?? false, 2);
    let ty = ly - 7;
    while (placed.some((p) => Math.abs(p - ty) < 17)) ty += 17;
    placed.push(ty);
    cv.text(`${line.label} ${line.price.toFixed(2)}`, right + 8, ty, line.color, 2);
  }
  if (input.footer) {
    cv.text(input.footer[0], left, H - 26, MUTED, 2);
    cv.text(input.footer[1], right - textWidth(input.footer[1]), H - 26, MUTED, 2);
  }
  cv.text("TARZAN TOWN", W - 16 - textWidth("TARZAN TOWN", 2), 14, MUTED, 2);
  return cv.px;
}

// ---- TradingView look (signal and setup-check pictures) ----------------------------------------------------------------
// Clean and readable: black chart, TradingView candles, few words on the candles. Every level ends in a tag on the price
// scale (like TradingView), the setup's steps sit in a strip under the chart (green met, orange awaited), the side is a
// badge in the header and an arrow on the entry candle, and the position tool runs from the entry when there is a trade.
const TV = {
  bg: [0, 0, 0] as RGB, grid: [38, 42, 52] as RGB, text: [215, 218, 226] as RGB, muted: [120, 123, 134] as RGB,
  up: [8, 153, 129] as RGB, down: [242, 54, 69] as RGB, white: [235, 235, 235] as RGB, ob: [41, 98, 255] as RGB,
  wait: [249, 115, 22] as RGB, choch: [217, 70, 239] as RGB, ema20: [96, 165, 250] as RGB, ema50: [192, 132, 252] as RGB,
  tag: [80, 84, 96] as RGB,
};

function drawTv(input: ChartInput, marks: ChartMarks): Uint8Array {
  const cv = new Canvas();
  cv.rect(0, 0, W - 1, H - 1, TV.bg);
  const left = 12, right = W - 180, top = 74, bottom = H - 66;
  const candles = input.candles;
  const n = Math.max(1, candles.length);
  const find = (label: string) => input.lines.find((l) => l.label === label)?.price ?? NaN;
  const entry = find("ENTRY"), sl = find("SL"), tp = find("TP1"), now = find("NOW");
  const trade = [entry, sl, tp].every(Number.isFinite);
  // Candles take the left part; the right part shows the position tool or the awaited levels.
  const plotRight = left + (right - left) * 0.8;
  const step = (plotRight - left) / n, body = Math.max(2, Math.floor(step * 0.6));
  const structure = (marks.structure ?? []).slice(-3);
  const cHi = Math.max(...candles.map((k) => k.h)), cLo = Math.min(...candles.map((k) => k.l)), span = cHi - cLo || 1;
  const near = (p: number) => Number.isFinite(p) && p > cLo - 1.5 * span && p < cHi + 1.5 * span;
  const levels = marks.levels.filter((l) => near(l.price));
  const plan = marks.plan ?? null;
  const prices = [cHi, cLo, ...(trade ? [entry, sl, tp] : [now]), ...(plan ? [plan.entry, plan.sl, plan.tp] : []), ...levels.map((l) => l.price), ...marks.points.map((p) => p.price)].filter(Number.isFinite);
  let lo = Math.min(...prices), hi = Math.max(...prices);
  if (!(hi > lo)) { hi = lo + 1; lo -= 1; }
  const pad = (hi - lo) * 0.07; lo -= pad; hi += pad;
  const y = (p: number) => top + (hi - p) / (hi - lo) * (bottom - top);
  const clipY = (v: number) => Math.max(top, Math.min(bottom, v));
  // The candle length is the median spacing (a short session candle or a weekend gap must not distort future times).
  const gaps = candles.slice(1).map((k, i) => k.t - candles[i].t).filter((g) => g > 0).sort((a, b) => a - b);
  let ms = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 60_000;
  if (!Number.isFinite(ms) || ms <= 0) ms = 60_000;
  const xAt = (t: number) => {
    if (!candles.length || t < candles[0].t) return left;
    const last = candles.length - 1;
    if (t > candles[last].t) return Math.min(right, left + step * (last + 0.5 + (t - candles[last].t) / ms));
    let k = 0;
    while (k + 1 < candles.length && candles[k + 1].t <= t) k++;
    return left + step * (k + 0.5);
  };
  // Words on the chart never cover each other or a marker; a word with no free place is left out.
  const taken: [number, number, number, number][] = [];
  const free = (a: number, b: number, c: number, d: number) => !taken.some(([x0, y0, x1, y1]) => a < x1 && c > x0 && b < y1 && d > y0);
  const word = (s: string, x: number, yy: number, color: RGB, box = true) => {
    const w = textWidth(s, 2), lx = Math.max(left, Math.min(right - w - 6, x));
    for (const shift of [0, -16, 16, -32, 32]) {
      const ly = Math.max(top + 2, Math.min(bottom - 16, yy + shift));
      if (!free(lx - 3, ly - 3, lx + w + 2, ly + 16)) continue;
      taken.push([lx - 3, ly - 3, lx + w + 2, ly + 16]);
      if (box) cv.rect(lx - 3, ly - 3, lx + w + 2, ly + 16, TV.bg, 0.8);
      cv.text(s, lx, ly, color, 2);
      return;
    }
  };
  const ei = (() => { const after = input.entryAt === undefined ? -1 : candles.findIndex((k) => k.t >= input.entryAt!); return after < 0 ? candles.length - 1 : Math.max(0, after - 1); })();
  for (const p of marks.points) {
    const px = xAt(p.t), py = y(p.price);
    taken.push(p.kind === "entry" ? [px - 12, Math.min(py, py + (marks.side === "BUY" ? 26 : -26)), px + 12, Math.max(py, py + (marks.side === "BUY" ? 26 : -26))] : [px - 9, py - 9, px + 9, py + 9]);
  }

  // Header: title, side badge, time.
  cv.text(input.title, left, 12, TV.text, 3);
  // A trade: BUY · LONG / SELL · SHORT on its colour. A setup still forming: BUY SETUP / SELL SETUP on grey.
  const sideColor = marks.side === "BUY" ? TV.up : marks.side === "SELL" ? TV.down : TV.text;
  const badge = !marks.side ? "NO SIDE YET" : trade ? (marks.side === "BUY" ? "BUY · LONG" : "SELL · SHORT") : `${marks.side} SETUP`;
  const bw = textWidth(badge, 2) + 18, bx = W - 12 - bw;
  cv.rect(bx, 10, bx + bw, 36, trade ? sideColor : TV.tag);
  cv.text(badge, bx + 9, 16, trade ? [255, 255, 255] : sideColor, 2);
  if (input.subtitle) cv.text(input.subtitle, left, 48, TV.muted, 2);
  cv.text("TARZAN TOWN", W - 12 - textWidth("TARZAN TOWN", 2), 48, TV.muted, 2);

  // Grid (dotted) and the averages' legend.
  for (let k = 0; k <= 4; k++) { const gy = Math.round(top + k * (bottom - top) / 4); for (let x = left; x <= right; x += 6) cv.dot(x, gy, TV.grid); }
  for (let k = 1; k < 4; k++) { const gx = Math.round(left + k * (right - left) / 4); for (let yy = top; yy <= bottom; yy += 6) cv.dot(gx, yy, TV.grid); }

  // Zones behind everything: a light box with its name in the corner.
  for (const z of marks.zones) {
    const isOb = /^OB (M|H1)/.test(z.label);
    const color = isOb ? TV.ob : z.dir === 1 ? TV.up : TV.down;
    const x0 = xAt(z.from), x1 = right;
    const ya = clipY(y(z.top)), yb = clipY(y(z.bottom));
    if (yb - ya < 1) continue;
    cv.rect(x0, ya, x1, yb, color, isOb ? 0.2 : 0.12);
    if (ya > top) cv.hline(x0, x1, ya, color);
    if (yb < bottom) cv.hline(x0, x1, yb, color);
    // The 4H zone is named in its left corner; a small entry-timeframe OB at its right end, clear of the candles.
    if (isOb) word(z.label, x1 - textWidth(z.label, 2) - 8, yb + 3, color, false);
    else word(z.label, x0 + 4, ya + 4, color, false);
  }
  // Position tool from the entry candle (signals and complete setups).
  const ex = left + step * (ei + 0.5);
  if (trade) {
    cv.rect(ex, y(Math.max(entry, tp)), right, y(Math.min(entry, tp)), TV.up, 0.2);
    cv.rect(ex, y(Math.max(entry, sl)), right, y(Math.min(entry, sl)), TV.down, 0.2);
    cv.hline(ex, right, Math.round(y(entry)), TV.muted, false, 2);
    const ty = y(tp), ey = y(entry), len = right - 24 - ex;
    for (let k = 0; k <= len; k++) if (Math.floor(k / 8) % 2 === 0) cv.dot(ex + k, ey + (ty - ey) * k / len, TV.white, 0.6);
  } else if (Number.isFinite(now)) {
    cv.hline(left, right, Math.round(y(now)), TV.tag, true, 1);
  }
  // Planned position at its own time (future part allowed), labelled; and the event lines with their names on top.
  if (plan) {
    // At least 40 px wide so the planned trade stays visible on H4 (its two hours are half a candle there).
    const x0 = Math.min(right - 40, xAt(plan.from)), x1 = Math.min(right, Math.max(x0 + 40, xAt(plan.to)));
    cv.rect(x0, y(Math.max(plan.entry, plan.tp)), x1, y(Math.min(plan.entry, plan.tp)), TV.up, 0.24);
    cv.rect(x0, y(Math.max(plan.entry, plan.sl)), x1, y(Math.min(plan.entry, plan.sl)), TV.down, 0.24);
    cv.hline(x0, x1, Math.round(y(plan.entry)), TV.white, true, 2);
  }
  for (const ev of marks.events ?? []) {
    const x = Math.round(xAt(ev.t));
    if (x <= left || x > right) continue;
    const color = ev.kind === "news" ? TV.wait : TV.ema20;
    for (let yy = top; yy <= bottom; yy++) if (Math.floor(yy / 5) % 2 === 0) { cv.dot(x, yy, color); cv.dot(x + 1, yy, color); }
  }
  // Averages
  for (const sr of marks.series) {
    const color = sr.kind === "ema20" ? TV.ema20 : TV.ema50;
    let prev: [number, number] | null = null;
    for (const [t, v] of sr.points) {
      const pt: [number, number] = [xAt(t), y(v)];
      if (prev && pt[1] >= top && pt[1] <= bottom && prev[1] >= top && prev[1] <= bottom) cv.line(prev[0], prev[1], pt[0], pt[1], color, 2);
      prev = pt;
    }
  }
  // Candles
  candles.forEach((k, i) => {
    const cx = left + step * (i + 0.5), color = k.c >= k.o ? TV.up : TV.down;
    cv.vline(cx, y(k.h), y(k.l), color);
    cv.rect(cx - body / 2, y(Math.max(k.o, k.c)), cx + body / 2, Math.max(y(Math.min(k.o, k.c)), y(Math.max(k.o, k.c)) + 1), color);
  });
  // Levels: a line to the price scale (its name and price are on the tag there).
  const levelColor = (kind: string) => kind === "liquidity" ? TV.white : kind === "wait" ? TV.wait : kind === "choch" || kind === "break" ? TV.choch : TV.muted;
  for (const lv of levels) {
    const ly = Math.round(y(lv.price));
    if (ly < top || ly > bottom) continue;
    cv.hline(Math.min(xAt(lv.from), right - 20), right, ly, levelColor(lv.kind), lv.dashed ?? lv.kind === "target_liquidity", lv.kind === "liquidity" ? 2 : 1);
  }
  // Structure: the last three breaks, thin, with BOS / CHOCH on them.
  for (const e of structure) {
    const color = e.dir === 1 ? TV.up : TV.down, ly = Math.round(y(e.price));
    if (ly < top || ly > bottom) continue;
    const x0 = xAt(e.from), x1 = Math.max(x0 + 8, xAt(e.to));
    cv.hline(x0, x1, ly, color, false, 1);
    word(e.kind, (x0 + x1) / 2 - textWidth(e.kind, 2) / 2, e.dir === 1 ? ly - 17 : ly + 3, color);
  }
  // Markers: entry arrow (LONG / SHORT), sweep and pullback rings.
  for (const p of marks.points) {
    const px = xAt(p.t), py = y(p.price);
    if (p.kind === "entry") {
      const up = marks.side === "BUY", tip = up ? py + 6 : py - 6;
      cv.arrow(px, tip, 18, up, up ? TV.up : TV.down);
    } else cv.circle(px, py, 7, p.kind === "sweep" ? TV.white : TV.ema20);
  }
  for (const p of marks.points) {
    const px = xAt(p.t), py = y(p.price);
    if (p.kind === "entry") {
      const up = marks.side === "BUY", text = up ? "LONG" : "SHORT";
      word(text, px - textWidth(text, 2) - 16, up ? py + 18 : py - 34, up ? TV.up : TV.down);
    } else word(p.kind === "sweep" ? "SWEEP" : p.label, px + 12, p.above ? py - 26 : py + 10, p.kind === "sweep" ? TV.white : TV.ema20);
  }
  for (const ev of marks.events ?? []) {
    const x = Math.round(xAt(ev.t));
    if (x <= left || x > right) continue;
    const w = textWidth(ev.label, 2);
    const leftSide = ev.kind !== "news" || x + 4 + w > right - 4;
    word(ev.label, leftSide ? x - w - 6 : x + 4, ev.kind === "news" ? top + 4 : top + 24, ev.kind === "news" ? TV.wait : TV.ema20);
  }
  if (plan) {
    const x0 = Math.min(right - 40, xAt(plan.from));
    word(plan.label, x0 - 2, y(Math.max(plan.entry, plan.tp, plan.sl)) - 20, plan.side === "BUY" ? TV.up : TV.down);
  }
  if (marks.series.length) {
    // The averages' legend sits on the header line, left of the brand.
    let lx = W - 12 - textWidth("TARZAN TOWN", 2) - 20;
    for (const sr of [...marks.series].reverse()) { lx -= textWidth(sr.label, 2) + 12; cv.text(sr.label, lx, 48, sr.kind === "ema20" ? TV.ema20 : TV.ema50, 2); }
  }

  // Price scale tags: trade, now and every level, never overlapping.
  const tags: { text: string; price: number; color: RGB }[] = [
    ...(trade ? [
      { text: `TP ${tp.toFixed(2)}`, price: tp, color: TV.up }, { text: `ENTRY ${entry.toFixed(2)}`, price: entry, color: TV.tag },
      { text: `SL ${sl.toFixed(2)}`, price: sl, color: TV.down },
    ] : Number.isFinite(now) ? [{ text: `NOW ${now.toFixed(2)}`, price: now, color: TV.tag }] : []),
    ...(plan ? [{ text: `TP ${plan.tp.toFixed(2)}`, price: plan.tp, color: TV.up }, { text: `SL ${plan.sl.toFixed(2)}`, price: plan.sl, color: TV.down }] : []),
    ...levels.map((l) => ({ text: `${l.label} ${l.price.toFixed(2)}`, price: l.price, color: levelColor(l.kind) })),
  ].filter((t) => Number.isFinite(t.price) && y(t.price) >= top - 10 && y(t.price) <= bottom + 10).sort((a, b) => b.price - a.price);
  const placed: number[] = [];
  for (const t of tags) {
    let ty = Math.round(y(t.price)) - 11;
    while (placed.some((p) => Math.abs(p - ty) < 24)) ty += 24;
    if (ty > bottom + 4) continue;
    placed.push(ty);
    const dark = t.color === TV.white || t.color === TV.wait;
    cv.rect(right + 3, ty, W - 3, ty + 21, t.color);
    cv.text(t.text, right + 6, ty + 4, dark ? [0, 0, 0] : [255, 255, 255], 2);
  }

  // Steps strip under the chart: ● met, ○ awaited.
  const list = marks.checklist ?? [];
  if (list.length) {
    cv.hline(left, W - 12, H - 56, TV.grid);
    const done = list.filter((s) => s.ok).length;
    let x = left;
    const head = `SETUP ${done}/${list.length}`;
    cv.text(head, x, H - 40, done === list.length ? TV.up : TV.text, 2);
    x += textWidth(head, 2) + 22;
    for (const s of list) {
      const w = textWidth(s.label, 2) + 32;
      if (x + w > W - 8) break;
      const cy = H - 33;
      if (s.ok) { for (let r = 0; r <= 6; r++) cv.circle(x + 7, cy, r, TV.up); } else cv.circle(x + 7, cy, 6, TV.wait);
      cv.text(s.label, x + 20, H - 40, s.ok ? TV.text : TV.muted, 2);
      x += w;
    }
  } else if (input.footer) {
    cv.text(input.footer[0], left, H - 26, TV.muted, 2);
    cv.text(input.footer[1], plotRight - textWidth(input.footer[1]), H - 26, TV.muted, 2);
  }
  return cv.px;
}

// ---- PNG -----------------------------------------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (bytes: Uint8Array) => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4); out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
async function zlib(data: Uint8Array) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function encodePng(rgba: Uint8Array, width = W, height = H): Promise<Uint8Array> {
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let yy = 0; yy < height; yy++) { raw[yy * (width * 4 + 1)] = 0; raw.set(rgba.subarray(yy * width * 4, (yy + 1) * width * 4), yy * (width * 4 + 1) + 1); }
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, width); v.setUint32(4, height); ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", await zlib(raw)), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export const chartPng = async (input: ChartInput) => encodePng(drawChart(input));
