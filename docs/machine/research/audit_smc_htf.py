# Independent check of SMC-HTF-1 trades on raw candles: CHoCH candle closed through the level, swept low inside the
# 4H zone (tolerance 0.25 x 4H ATR, taken as 1% of price at most), stop beyond the swept low, and the swept low below an
# earlier H1 swing low (2/2 fractal confirmed before the sweep).
import json, re, sys, csv, bisect
data, out = sys.argv[1], sys.argv[2]
load = lambda tf: {int(r[0]): tuple(map(float, r[1:5])) for r in list(csv.reader(open(f"{data}/{tf}.csv")))[1:]}
cfg = json.load(open(out))[0]; tf = cfg["tf"]; ms = 300000 if tf == "M5" else 900000
E = load(tf); H1 = load("H1"); hk = sorted(H1)
bad = {"choch_close": 0, "in_zone": 0, "stop": 0, "sweep": 0}
for tr in cfg["trades"]:
    d = tr["d"]; t = tr["c"] - ms; o, h, l, c = E[t]; why = " ".join(tr["why"])
    lvl = float(re.search(r"CHoCH (?:up|down) through ([\d.]+)", why).group(1))
    bad["choch_close"] += not (c > lvl - 0.006 if d == 1 else c < lvl + 0.006)
    bot, top = map(float, re.search(r"4H ([\d.]+)-([\d.]+)", why).groups())
    ext = float(re.search(r"liquidity taken at ([\d.]+)", why).group(1))
    tol = 0.01 * ext
    bad["in_zone"] += not ((bot - tol <= ext <= top + 0.006) if d == 1 else (bot - 0.006 <= ext <= top + tol))
    bad["stop"] += not (d * (ext - tr["sl"]) > 0)
    # find the candle of the swept extreme (within 16 candles before entry) and an H1 swing confirmed before it
    ks = [t - j * ms for j in range(0, 17) if t - j * ms in E]
    kx = next((k for k in ks if abs((E[k][2] if d == 1 else E[k][1]) - ext) < 0.006), None)
    ok = False
    if kx is not None:
        n = bisect.bisect_right(hk, kx - 3600000)  # H1 candles closed by the sweep candle's open
        for j in range(n - 1, max(2, n - 400), -1):
            k = hk[j]
            if j + 2 >= n: continue  # needs 2 closed candles after it before the sweep
            p = H1[k][2] if d == 1 else H1[k][1]
            left = all((H1[hk[j - q]][2] > p) if d == 1 else (H1[hk[j - q]][1] < p) for q in (1, 2))
            right = all((H1[hk[j + q]][2] >= p) if d == 1 else (H1[hk[j + q]][1] <= p) for q in (1, 2))
            if left and right:
                ok = (ext < p) if d == 1 else (ext > p); break
    bad["sweep"] += not ok
print(cfg["id"], len(cfg["trades"]), "trades; failures:", bad)
