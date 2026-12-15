"""Airbnb revenue estimate per building x bedroom count, from Inside Airbnb's Rio snapshot (CC0).
Comps = entire-home listings with modelled bookings (estimated_revenue_l365d > 0), same bedroom count (0 = studio, 4 = 4+), nearest to the building
(actively operated only: >= 60 booked nights; radius grows 400 m -> 800 m -> 1.5 km -> 3 km until >= 12 comps). Reports median / p25 / p75 of Inside Airbnb's own
12-month revenue estimate (BRL), plus median nightly rate and occupancy.
Usage: python3 -I scripts/airbnb.py /path/to/listings.csv.gz"""
import csv, gzip, json, math, pathlib, statistics as st, sys
root = pathlib.Path(__file__).resolve().parent.parent
rows = []
for r in csv.DictReader(gzip.open(sys.argv[1], 'rt', encoding='utf8')):
    if r['room_type'] != 'Entire home/apt' or not r['estimated_revenue_l365d'] or float(r['estimated_revenue_l365d']) <= 0 or float(r['estimated_occupancy_l365d'] or 0) < 60: continue   # actively operated listings only (>= 60 booked nights/yr)
    try: lat, lon = float(r['latitude']), float(r['longitude']); price = float(r['price'].replace('$', '').replace(',', ''))
    except ValueError: continue
    bd = r['bedrooms']; acc = int(r['accommodates'] or 0)
    if bd == '': continue
    cls = int(min(float(bd), 4))
    rows.append((lat, lon, cls, float(r['estimated_revenue_l365d']), float(r['estimated_occupancy_l365d'] or 0), price))
print(len(rows), 'comps')
def q(v, p): v = sorted(v); return v[min(len(v) - 1, int(p * (len(v) - 1)))]
props = json.loads((root/'data/properties_geo.json').read_text()); out = {}
for p in props:
    if not p.get('coords'): continue
    lon0, lat0 = p['coords']; k = math.cos(math.radians(lat0)) * 111320
    near = sorted(((math.hypot((r[1] - lon0) * k, (r[0] - lat0) * 110574), r) for r in rows if abs(r[0] - lat0) < .03 and abs(r[1] - lon0) < .035), key=lambda x: x[0])
    res = {}
    for cls in (0, 1, 2, 3, 4):
        c = [(d, r) for d, r in near if r[2] == cls]
        for rad in (400, 800, 1500, 3000):
            sel = [r for d, r in c if d <= rad]
            if len(sel) >= 12: break
        if len(sel) < 5: continue
        rev = [r[3] for r in sel]
        res[str(cls)] = dict(rev=round(st.median(rev)), lo=round(q(rev, .25)), hi=round(q(rev, .75)), adr=round(st.median(r[5] for r in sel)), occ=round(st.median(r[4] for r in sel)), n=len(sel), r=rad)
    # a bigger unit should never be estimated below a smaller one in the same building area
    top = None
    for cls in ('0', '1', '2', '3', '4'):
        if cls not in res: continue
        if top:
            for k in ('rev', 'lo', 'hi'): res[cls][k] = max(res[cls][k], top[k])
        top = res[cls]
    out[p['slug']] = res
(root/'data/airbnb.json').write_text(json.dumps(out, separators=(',', ':')))
print(len(out), 'buildings;', sum(len(v) for v in out.values()), 'building-bedroom estimates')
