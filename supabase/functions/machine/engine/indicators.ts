// Indicators on closed candles. Value i uses candles 0..i only. Missing values are NaN.
import type { Candles } from "./types.ts";

export function atr(c: Candles, period: number): number[] {
  const out = new Array<number>(c.t.length).fill(NaN);
  let sum = 0;
  let value = NaN;
  for (let i = 0; i < c.t.length; i++) {
    const range = i === 0 ? c.h[i] - c.l[i] : Math.max(c.h[i] - c.l[i], Math.abs(c.h[i] - c.c[i - 1]), Math.abs(c.l[i] - c.c[i - 1]));
    if (i < period) {
      sum += range;
      if (i === period - 1) value = sum / period;
    } else {
      value = (value * (period - 1) + range) / period;
    }
    if (i >= period - 1) out[i] = value;
  }
  return out;
}

export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  const k = 2 / (period + 1);
  let value = NaN;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    if (i < period) {
      sum += values[i];
      if (i === period - 1) value = sum / period;
    } else {
      value = values[i] * k + value * (1 - k);
    }
    if (i >= period - 1) out[i] = value;
  }
  return out;
}

export function rsi(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    const up = Math.max(change, 0);
    const down = Math.max(-change, 0);
    if (i <= period) {
      gain += up;
      loss += down;
      if (i === period) {
        gain /= period;
        loss /= period;
      }
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
    }
    if (i >= period) out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

/** MACD histogram (fast EMA - slow EMA, minus its signal EMA). */
export function macdHist(values: number[], fast = 12, slow = 26, signal = 9): number[] {
  const fastLine = ema(values, fast);
  const slowLine = ema(values, slow);
  const line = values.map((_, i) => fastLine[i] - slowLine[i]);
  const start = line.findIndex((value) => !Number.isNaN(value));
  const out = new Array<number>(values.length).fill(NaN);
  if (start < 0) return out;
  const signalLine = ema(line.slice(start), signal);
  for (let i = start; i < values.length; i++) out[i] = line[i] - signalLine[i - start];
  return out;
}
