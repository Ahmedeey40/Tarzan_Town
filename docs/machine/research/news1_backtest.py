# NEWS-1 backtest exactly as pre-registered in docs/machine/strategy-news.md (commit 4ba59f0).
# python3 news_bt.py <M5.csv> <events.csv> <XAU|BTC> <out.json>
import csv, json, sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
m5path, evpath, sym, outpath = sys.argv[1:5]
NY = ZoneInfo("America/New_York"); UTC = ZoneInfo("UTC")
M5, M15 = 300_000, 900_000
t, o, h, l, c = [], [], [], [], []
for r in list(csv.reader(open(m5path)))[1:]:
    t.append(int(r[0])); o.append(float(r[1])); h.append(float(r[2])); l.append(float(r[3])); c.append(float(r[4]))
idx = {x: i for i, x in enumerate(t)}
# M15 from M5 and ATR(14) like the engine (Wilder)
qt, qh, ql, qc = [], [], [], []
for i in range(len(t)):
    b = t[i] // M15 * M15
    if not qt or qt[-1] != b: qt.append(b); qh.append(h[i]); ql.append(l[i]); qc.append(c[i])
    else: qh[-1] = max(qh[-1], h[i]); ql[-1] = min(ql[-1], l[i]); qc[-1] = c[i]
atr = [float("nan")] * len(qt); s = 0.0; v = float("nan")
for i in range(len(qt)):
    tr = qh[i] - ql[i] if i == 0 else max(qh[i] - ql[i], abs(qh[i] - qc[i - 1]), abs(ql[i] - qc[i - 1]))
    if i < 14:
        s += tr
        if i == 13: v = s / 14
    else: v = (v * 13 + tr) / 14
    if i >= 13: atr[i] = v
import bisect
def atr_before(T):  # last M15 closed by T
    k = bisect.bisect_right(qt, T - M15) - 1
    return atr[k] if k >= 0 else float("nan")
def cost(price):  # total price cost of a trade (entry + exit)
    return 0.40 + 0.10 + 0.10 if sym == "XAU" else 0.0004 * price + 10 + 10
events = list(csv.DictReader(open(evpath)))
out = {"C": [], "B": [], "skipped": []}
for ev in events:
    local = datetime.fromisoformat(f"{ev['date_ny']}T{ev['time_ny']}:00").replace(tzinfo=NY)
    T = int(local.astimezone(UTC).timestamp() * 1000)
    if any(T + k * M5 not in idx for k in range(3)):
        out["skipped"].append(ev["date_ny"] + " " + ev["event"]); continue
    a = idx[T]; R_o, R_c = o[a], c[a + 2]; R_h, R_l = max(h[a:a + 3]), min(l[a:a + 3]); rng = R_h - R_l
    A = atr_before(T)
    if not (A == A) or rng <= 0: out["skipped"].append(ev["date_ny"] + " " + ev["event"]); continue
    mid = R_l + 0.5 * rng
    close_ny = local.replace(hour=16, minute=45)
    stop_at = int(close_ny.astimezone(UTC).timestamp() * 1000)
    def simulate(d, k_entry):  # entry at the close of candle k_entry
        e = c[k_entry]; sl = mid - d * 0.1 * A; risk = d * (e - sl)
        if risk <= 0: return None
        tp = e + d * 2 * risk
        t_entry = t[k_entry] + M5; t_end = min(t_entry + 6 * 3600_000, stop_at)
        exit_p, why, k = None, None, k_entry + 1
        while k < len(t) and t[k] < t_end:
            hit_sl = l[k] <= sl if d == 1 else h[k] >= sl
            hit_tp = h[k] >= tp if d == 1 else l[k] <= tp
            if hit_sl: exit_p, why = sl, "sl"; break
            if hit_tp: exit_p, why = tp, "tp"; break
            if t[k] + M5 >= t_end: exit_p, why = c[k], "time"; break
            k += 1
        if exit_p is None:  # data ended / gap: close at the last candle before t_end
            exit_p, why = c[min(k, len(t)) - 1], "time"
        r = (d * (exit_p - e) - cost(e)) / risk
        return {"event": ev["event"], "date": ev["date_ny"], "dir": d, "entry_t": t_entry, "entry": round(e, 3), "sl": round(sl, 3), "tp": round(tp, 3), "out": why, "r": round(r, 4), "risk": round(risk, 3), "range_atr": round(rng / A, 2)}
    # Variant C
    body = abs(R_c - R_o); dC = 1 if R_c > R_o else -1
    outer = (R_c >= R_l + 0.7 * rng) if dC == 1 else (R_c <= R_h - 0.7 * rng)
    if body >= 1.5 * A and outer:
        res = simulate(dC, a + 2)
        if res: out["C"].append(res)
    # Variant B: first M5 close beyond R's high/low from T+15 to T+120
    k = a + 3
    while k < len(t) and t[k] + M5 <= T + 120 * 60_000:
        if c[k] > R_h: res = simulate(1, k); break
        if c[k] < R_l: res = simulate(-1, k); break
        k += 1
    else: res = None
    if res: out["B"].append(res)
json.dump(out, open(outpath, "w"))
print(sym, "events", len(events), "C", len(out["C"]), "B", len(out["B"]), "skipped", len(out["skipped"]))
