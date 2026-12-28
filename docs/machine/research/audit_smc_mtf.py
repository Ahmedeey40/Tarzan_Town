# Independent check of SMC-MTF-1 trades against the raw candles: retest of a box (low reaches 0, close beyond 0.5),
# confirmation on the entry candle, stop beyond candle and box, M30 close through the CHoCH level within 16 M30 candles.
import json, re, sys, csv
data, out = sys.argv[1], sys.argv[2]
def load(tf):
    rows = list(csv.reader(open(f"{data}/{tf}.csv")))[1:]
    return {int(r[0]): tuple(map(float, r[1:5])) for r in rows}
cfg = json.load(open(out))[0]
tf = cfg["tf"]; ms = 300000 if tf == "M5" else 900000
E = load(tf); M5 = load("M5")
# M30 from M5 (the model builds M30 from the entry candles; M15 entries -> from M15)
base = E
m30 = {}
for t in sorted(base):
    b = t // 1800000 * 1800000; o, h, l, c = base[t]
    if b not in m30: m30[b] = [o, h, l, c]
    else: x = m30[b]; x[1] = max(x[1], h); x[2] = min(x[2], l); x[3] = c
import bisect
m30k = sorted(m30)
def m30keys_upto(now):
    return m30k[:bisect.bisect_right(m30k, now - 1800000)]
keys = sorted(E); pos = {t: i for i, t in enumerate(keys)}
bad = {"retest": 0, "confirm": 0, "stop": 0, "choch": 0}
for tr in cfg["trades"]:
    d = tr["d"]; t = tr["c"] - ms; o, h, l, c = E[t]; i = pos[t]
    why = " ".join(tr["why"])
    boxes = [(float(a), float(b)) for a, b in re.findall(r"(?:OB|FVG|IFVG|BBR) ([\d.]+)-([\d.]+)", why)]
    ok = any((l <= top + 0.006 and c > (top + bot) / 2 - 0.006) if d == 1 else (h >= bot - 0.006 and c < (top + bot) / 2 + 0.006) for bot, top in boxes)
    bad["retest"] += not ok
    po, ph, pl, pc = E[keys[i - 1]]
    eng = (c > o and pc < po and c >= po and o <= pc and abs(c - o) > abs(pc - po)) if d == 1 else (c < o and pc > po and c <= po and o >= pc and abs(c - o) > abs(pc - po))
    rng = h - l; body = abs(c - o); size = max(body, rng * 0.05)
    lower = min(o, c) - l; upper = h - max(o, c)
    pin = (lower >= 2 * size and lower >= 0.6 * rng and c >= l + 0.6 * rng) if d == 1 else (upper >= 2 * size and upper >= 0.6 * rng and c <= h - 0.6 * rng)
    prev = [E[keys[k]] for k in range(i - 5, i)]
    ref = min(p[2] for p in prev) if d == 1 else max(p[1] for p in prev)
    sw = (l < ref and c > ref and c > o) if d == 1 else (h > ref and c < ref and c < o)
    bad["confirm"] += not (eng or pin or sw)
    deep = min([l] + [b for b, _ in boxes]) if d == 1 else max([h] + [tp for _, tp in boxes])
    bad["stop"] += not (d * (deep - tr["sl"]) > -0.01)
    lvl = float(re.search(r"CHoCH (?:up|down) through ([\d.]+)", why).group(1))
    now = tr["c"]; hit = False
    closed = [b for b in m30keys_upto(now)][-16:]
    for b in closed:
        if (m30[b][3] > lvl if d == 1 else m30[b][3] < lvl): hit = True
    bad["choch"] += not hit
print(cfg["id"], len(cfg["trades"]), "trades; failures:", bad)
