"""Download one local copy of every floor plan -> public/plans/<slug>/NN.<ext>, write data/plan_files.json"""
import json, pathlib, urllib.request, time, os, concurrent.futures as cf
root = pathlib.Path(__file__).resolve().parent.parent
props = json.loads((root/'data/properties.json').read_text())
jobs = []
for o in props:
    for i, f in enumerate(o['floorplans'], 1):
        ext = os.path.splitext(f['full'].split('?')[0])[1].lower() or '.jpg'
        jobs.append((o['slug'], i, f['full'], ext))
def run(j):
    slug, i, url, ext = j
    d = root/'public/plans'/slug; d.mkdir(parents=True, exist_ok=True)
    have = list(d.glob(f'{i:02d}.*'))
    if have and have[0].stat().st_size > 2000: return (slug, i, have[0].name)
    for k in range(5):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
            (d/f'{i:02d}{ext}').write_bytes(data); return (slug, i, f'{i:02d}{ext}')
        except Exception: time.sleep(2 + 3*k)
    return (slug, i, None)
with cf.ThreadPoolExecutor(6) as ex: res = list(ex.map(run, jobs))
out = {}
for slug, i, name in res: out.setdefault(slug, {})[i] = name
(root/'data/plan_files.json').write_text(json.dumps(out, indent=0))
print('downloaded', sum(1 for r in res if r[2]), 'of', len(jobs))
