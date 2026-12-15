"""Step 3b: per-address walkability from howwalkable.com's public page for each listing
(https://howwalkable.com/?lat=..&lon=..&q=..). The score + rating are in the page's own metadata (og:title / og:description).
Only the public page is requested (robots.txt: Allow /, Disallow /api/). Scores & text: CC BY 4.0, How Walkable."""
import json, re, html, time, pathlib, urllib.parse, urllib.request, concurrent.futures as cf
root = pathlib.Path(__file__).resolve().parent.parent
props = json.loads((root/'public/properties.json').read_text())
cache_f = root/'data/howwalkable.json'
cache = json.loads(cache_f.read_text()) if cache_f.exists() else {}
def url_for(p):
    lon, lat = p['coords']
    q = f"{p['address'] or p['name']}, {p['neighborhood'] if p['neighborhood'] != 'Other / not stated' else ''}, {p['city']} - RJ, Brazil".replace(', ,', ',')
    return 'https://howwalkable.com/?' + urllib.parse.urlencode({'lat': f'{lat:.6f}', 'lon': f'{lon:.6f}', 'q': q}, quote_via=urllib.parse.quote_plus)
def get(p):
    if p['slug'] in cache and cache[p['slug']].get('score') is not None: return
    u = url_for(p)
    for k in range(4):
        try:
            h = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (invexo-rj-map local project)'}), timeout=40).read().decode('utf8', 'replace')
            m = re.search(r'property="og:title" content="[^"]*walkability score: (\d+)/100"', h)
            d = re.search(r'property="og:description" content="([^"]*)"', h)
            cache[p['slug']] = {'score': int(m.group(1)) if m else None, 'rating': html.unescape(d.group(1)).split('.')[0] if d else None, 'url': u}
            time.sleep(0.6); return
        except Exception as e: time.sleep(3 * (k + 1))
    cache[p['slug']] = {'score': None, 'rating': None, 'url': u}
todo = [p for p in props if p['coords']]
with cf.ThreadPoolExecutor(2) as ex:
    for i, _ in enumerate(ex.map(get, todo)):
        if i % 50 == 0: cache_f.write_text(json.dumps(cache)); print(i, '/', len(todo), flush=True)
cache_f.write_text(json.dumps(cache))
sc = [v['score'] for v in cache.values() if v['score'] is not None]
print('scored', len(sc), 'of', len(todo), 'min', min(sc), 'max', max(sc), 'mean', round(sum(sc) / len(sc), 1))
