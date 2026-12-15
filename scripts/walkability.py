"""Step 3b: per-address walkability following How Walkable's PUBLISHED method (howwalkable.com/methodology, CC BY 4.0),
computed locally from OpenStreetMap places (Overpass). This is our own computation, not How Walkable's API output.
Simplifications: OSM places only (no Overture); constant route factor 1.3; no street-grid penalty."""
import json, math, time, pathlib, urllib.request, urllib.parse, sys
import numpy as np
root = pathlib.Path(__file__).resolve().parent.parent
(root/'raw/osm').mkdir(parents=True, exist_ok=True)
CATS = {
 'groceries':  '["shop"~"^(supermarket|grocery|greengrocer|butcher|bakery)$"]',
 'restaurants':'["amenity"~"^(restaurant|bar|pub|fast_food)$"]',
 'shopping':   '["shop"~"^(clothes|shoes|department_store|mall|convenience|bag|jewelry|sports|electronics|mobile_phone|gift|variety_store|furniture|beauty|hairdresser|pharmacy|chemist|optician|cosmetics|florist|stationery|toys|hardware|bicycle)$"]',
 'coffee':     '["amenity"="cafe"]',
 'banks':      '["amenity"="bank"]',
 'parks':      '["leisure"~"^(park|garden|playground)$"]',
 'schools':    '["amenity"~"^(school|kindergarten|college|university)$"]',
 'books':      '["shop"="books"],nwr["amenity"="library"]',
 'culture':    '["amenity"~"^(cinema|theatre|arts_centre)$"],nwr["tourism"~"^(museum|gallery)$"]',
}
SOUTH, NORTH, WEST, EAST = -23.10, -22.70, -43.80, -43.05
NX, NY = 5, 3
def fetch(cat, flt, tile):
    f = root/f'raw/osm/{cat}_{tile[0]}_{tile[1]}.json'
    if f.exists(): return json.loads(f.read_text())
    s, w, n, e = tile[2:]
    parts = flt.split(',nwr')
    q = '[out:json][timeout:120];(' + ''.join(f'nwr{p if i==0 else p}({s},{w},{n},{e});' for i, p in enumerate(parts)) + ');out center qt;'
    for k in range(5):
        try:
            r = urllib.request.urlopen(urllib.request.Request('https://overpass-api.de/api/interpreter', data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'invexo-rj-map-local/0.1'}), timeout=180)
            els = [{'lat': x.get('lat') or x['center']['lat'], 'lon': x.get('lon') or x['center']['lon'], 'name': x.get('tags', {}).get('name', '')} for x in json.loads(r.read())['elements'] if ('lat' in x or 'center' in x)]
            f.write_text(json.dumps(els)); time.sleep(2); return els
        except Exception as ex:
            print('retry', cat, tile[:2], ex, file=sys.stderr); time.sleep(10 * (k + 1))
    raise SystemExit('failed ' + cat)
pts = {}
for cat, flt in CATS.items():
    allp = []
    for i in range(NX):
        for j in range(NY):
            tile = (i, j, SOUTH + (NORTH - SOUTH) * j / NY, WEST + (EAST - WEST) * i / NX, SOUTH + (NORTH - SOUTH) * (j + 1) / NY, WEST + (EAST - WEST) * (i + 1) / NX)
            allp += fetch(cat, flt, tile)
    # de-dup by rounded coordinate+name
    seen = {}; [seen.setdefault((round(p['lat'], 5), round(p['lon'], 5), p['name']), p) for p in allp]
    pts[cat] = list(seen.values()); print(cat, len(pts[cat]), flush=True)
W = {'groceries': [3.0], 'restaurants': [.75, .45, .25, .25, .225, .225, .225, .225, .2, .2], 'shopping': [.5, .45, .4, .35, .3], 'coffee': [1.25, .75], 'banks': [1.0], 'parks': [1.0], 'schools': [1.0], 'books': [1.0], 'culture': [1.0]}
def fade(d):  # d = walking metres
    if d <= 400: return 1.0
    if d <= 1600: return 1 - 0.88 * (d - 400) / 1200
    if d <= 2400: return 0.12 * (1 - (d - 1600) / 800)
    return 0.0
arr = {c: np.array([[p['lat'], p['lon']] for p in v]) for c, v in pts.items()}
def score(lon, lat):
    out = {}; total = 0.0
    for c, w in W.items():
        a = arr[c]
        dy = (a[:, 0] - lat) * 111000; dx = (a[:, 1] - lon) * 102000
        d = np.hypot(dx, dy) * 1.3
        idx = np.argsort(d)[:len(w)]
        pts_c = sum(w[k] * fade(d[i]) for k, i in enumerate(idx))
        total += pts_c
        if len(idx): out[c] = {'points': round(pts_c, 2), 'max': sum(w) if False else round(sum(w), 2), 'nearest': pts[c][idx[0]]['name'] or '(unnamed)', 'min': round(d[idx[0]] / 80)}
    return round(min(100, total / 15 * 100)), out
props = json.loads((root/'public/properties.json').read_text())
res = {}
for p in props:
    if p['coords'] and WEST < p['coords'][0] < EAST and SOUTH < p['coords'][1] < NORTH and p['city'] == 'Rio de Janeiro':
        s, det = score(*p['coords']); res[p['slug']] = {'score': s, 'cats': det}
(root/'data/walk.json').write_text(json.dumps(res, ensure_ascii=False))
# calibration against How Walkable's public neighbourhood pages (Ipanema, Leblon, Copacabana, Botafogo, Flamengo)
print('scored', len(res))
for name, (lon, lat) in {'Ipanema': (-43.2036, -22.9836), 'Leblon': (-43.2238, -22.9847), 'Copacabana': (-43.1855, -22.9711), 'Botafogo': (-43.1842, -22.9513), 'Flamengo': (-43.1745, -22.9333)}.items():
    print(name, score(lon, lat)[0])
