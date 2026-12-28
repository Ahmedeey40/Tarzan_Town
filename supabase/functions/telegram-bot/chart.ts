// Entry chart for Telegram: the last candles, Entry, SL and TP lines, drawn straight into a PNG.
// No canvas or image library is needed inside the Edge Function: pixels, a 5×7 font and zlib (CompressionStream).

export type ChartCandle = { t: number; o: number; h: number; l: number; c: number };
export type ChartLine = { label: string; price: number; color: [number, number, number]; dashed?: boolean };
export type ChartInput = { title: string; subtitle?: string; candles: ChartCandle[]; lines: ChartLine[]; entryAt?: number; footer?: [string, string] };

const W = 960, H = 540;
const BG: [number, number, number] = [11, 18, 32];
const GRID: [number, number, number] = [30, 41, 59];
const TEXT: [number, number, number] = [226, 232, 240];
const MUTED: [number, number, number] = [100, 116, 139];
const UP: [number, number, number] = [34, 197, 94];
const DOWN: [number, number, number] = [239, 68, 68];
export const COLORS = { entry: [251, 191, 36] as [number, number, number], sl: [239, 68, 68] as [number, number, number], tp: [52, 211, 153] as [number, number, number] };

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
  const cv = new Canvas();
  const left = 16, right = W - 170, top = 78, bottom = H - 40;
  const candles = input.candles;
  const prices = [...candles.flatMap((k) => [k.h, k.l]), ...input.lines.map((l) => l.price)].filter(Number.isFinite);
  let lo = Math.min(...prices), hi = Math.max(...prices);
  if (!(hi > lo)) { hi = lo + 1; lo -= 1; }
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const y = (p: number) => top + (hi - p) / (hi - lo) * (bottom - top);

  cv.text(input.title, left, 14, TEXT, 3);
  if (input.subtitle) cv.text(input.subtitle, left, 46, MUTED, 2);
  for (let k = 0; k <= 4; k++) cv.hline(left, right, Math.round(top + k * (bottom - top) / 4), GRID);

  const n = Math.max(1, candles.length), step = (right - left) / n, body = Math.max(2, Math.floor(step * 0.62));
  candles.forEach((k, i) => {
    const cx = left + step * (i + 0.5), color = k.c >= k.o ? UP : DOWN;
    cv.vline(cx, y(k.h), y(k.l), color);
    cv.rect(cx - body / 2, y(Math.max(k.o, k.c)), cx + body / 2, Math.max(y(Math.min(k.o, k.c)), y(Math.max(k.o, k.c)) + 1), color);
  });
  if (input.entryAt !== undefined) {
    const i = candles.findIndex((k) => k.t >= input.entryAt!);
    if (i >= 0) cv.vline(left + step * (i + 0.5), top, bottom, COLORS.entry, true, 0.6);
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
