# NEWS-2 (pre-news T-10) exactly as pre-registered in docs/machine/strategy-news.md (commit 3c836a0).
import csv, json, sys, bisect
from datetime import datetime
from zoneinfo import ZoneInfo
m5path, evpath, outpath = sys.argv[1:4]
NY = ZoneInfo("America/New_York"); UTC = ZoneInfo("UTC"); M5, H1 = 300_000, 3_600_000
t, o, h, l, c = [], [], [], [], []
for r in list(csv.reader(open(m5path)))[1:]:
    t.append(int(r[0])); o.append(float(r[1])); h.append(float(r[2])); l.append(float(r[3])); c.append(float(r[4]))
idx = {x: i for i, x in enumerate(t)}
ht, hh, hl, hc = [], [], [], []
for i in range(len(t)):
    b = t[i] // H1 * H1
    if not ht or ht[-1] != b: ht.append(b); hh.append(h[i]); hl.append(l[i]); hc.append(c[i])
    else: hh[-1] = max(hh[-1], h[i]); hl[-1] = min(hl[-1], l[i]); hc[-1] = c[i]
atr = [float("nan")] * len(ht); s = 0.0; v = float("nan")
for i in range(len(ht)):
    tr = hh[i] - hl[i] if i == 0 else max(hh[i] - hl[i], abs(hh[i] - hc[i - 1]), abs(hl[i] - hc[i - 1]))
    if i < 14:
        s += tr
        if i == 13: v = s / 14
    else: v = (v * 13 + tr) / 14
    if i >= 13: atr[i] = v
def atr_by(T):
    k = bisect.bisect_right(ht, T - H1) - 1
    return atr[k] if k >= 0 else float("nan")
SPREAD, SLIP_IN, SLIP_OUT, STOP_EXTRA = 0.30, 0.10, 0.30, 0.30
out = {"C": [], "F": [], "S": [], "skipped": []}
def run(ev, d, e, k0, A, T, extra_in=0.0):
    sl = e - d * A; tp = e + d * 2 * A; risk = A; end = T + 2 * H1
    k = k0 + 1; exit_p = None; why = None
    while k < len(t) and t[k] < end:
        hs = l[k] <= sl if d == 1 else h[k] >= sl; ht_ = h[k] >= tp if d == 1 else l[k] <= tp
        if hs: exit_p, why = sl, "sl"; break
        if ht_: exit_p, why = tp, "tp"; break
        if t[k] + M5 >= end: exit_p, why = c[k], "time"; break
        k += 1
    if exit_p is None: exit_p, why = c[min(k, len(t)) - 1], "time"
    r = (d * (exit_p - e) - (SPREAD + SLIP_IN + extra_in + SLIP_OUT)) / risk
    return {"event": ev["event"], "date": ev["date_ny"], "dir": d, "entry_t": t[k0] + M5, "entry": round(e, 3), "out": why, "r": round(r, 4)}
for ev in csv.DictReader(open(evpath)):
    T = int(datetime.fromisoformat(f"{ev['date_ny']}T{ev['time_ny']}:00").replace(tzinfo=NY).astimezone(UTC).timestamp() * 1000)
    kd = T - 15 * 60_000  # M5 candle that ends at T-10 opens at T-15
    if kd not in idx or (T - 4 * H1) not in idx:
        out["skipped"].append(ev["date_ny"] + " " + ev["event"]); continue
    a = idx[kd]; A = atr_by(T - 10 * 60_000)
    if not (A == A) or A <= 0: out["skipped"].append(ev["date_ny"] + " " + ev["event"]); continue
    drift = c[a] - o[idx[T - 4 * H1]]
    if abs(drift) >= 0.5 * A:
        d = 1 if drift > 0 else -1
        out["C"].append(run(ev, d, c[a], a, A, T)); out["F"].append(run(ev, -d, c[a], a, A, T))
    # Variant S: last 30 minutes = 6 M5 candles ending at T-10
    win = [j for j in range(a - 5, a + 1) if j >= 0 and t[a] - t[j] <= 25 * 60_000]
    hi = max(h[j] for j in win) + 0.1 * A; lo = min(l[j] for j in win) - 0.1 * A
    k = a + 1; res = None
    while k < len(t) and t[k] < T + 30 * 60_000:
        up, dn = h[k] >= hi, l[k] <= lo
        if up and dn: res = run(ev, -1 if c[k] < o[k] else 1, hi if c[k] >= o[k] else lo, k, A, T, STOP_EXTRA); res["out"] = "both_sides_" + res["out"]
        elif up: res = run(ev, 1, hi, k, A, T, STOP_EXTRA)
        elif dn: res = run(ev, -1, lo, k, A, T, STOP_EXTRA)
        if res: break
        k += 1
    if res:
        # a stop entry candle that also hits the stop counts as a loss at once (conservative)
        d = res["dir"]; e = hi if d == 1 else lo
        if (d == 1 and l[k] <= e - A) or (d == -1 and h[k] >= e + A): res["r"] = round((-A - (SPREAD + SLIP_IN + STOP_EXTRA + SLIP_OUT)) / A, 4); res["out"] = "sl_same_candle"
        out["S"].append(res)
json.dump(out, open(outpath, "w"))
print({k: len(v) for k, v in out.items()})
