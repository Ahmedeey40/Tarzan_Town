// Build higher-timeframe candles from lower ones (UTC-aligned buckets; D1 starts at 00:00 UTC like the data source).
import { TF_MS, type Candles, type TF } from "./types.ts";

export function aggregate(base: Candles, tf: TF): Candles {
  const ms = TF_MS[tf];
  const out: Candles = { tf, ms, t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
  let bucket = NaN;
  let n = 0;
  let spread = 0;
  for (let i = 0; i < base.t.length; i++) {
    const b = Math.floor(base.t[i] / ms) * ms;
    if (b !== bucket) {
      if (n) out.sp[out.sp.length - 1] = spread / n;
      bucket = b;
      out.t.push(b);
      out.o.push(base.o[i]);
      out.h.push(base.h[i]);
      out.l.push(base.l[i]);
      out.c.push(base.c[i]);
      out.v.push(base.v[i]);
      out.sp.push(base.sp[i]);
      n = 1;
      spread = base.sp[i];
    } else {
      const k = out.t.length - 1;
      if (base.h[i] > out.h[k]) out.h[k] = base.h[i];
      if (base.l[i] < out.l[k]) out.l[k] = base.l[i];
      out.c[k] = base.c[i];
      out.v[k] += base.v[i];
      spread += base.sp[i];
      n++;
    }
  }
  if (n) out.sp[out.sp.length - 1] = spread / n;
  return out;
}

export function emptyCandles(tf: TF): Candles {
  return { tf, ms: TF_MS[tf], t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
}
