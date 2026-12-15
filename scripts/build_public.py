"""Step 4: merge geocoded properties + local plan files + OCR text -> public/properties.json
Plan <-> unit matching: a plan is attached to a unit when a m² figure printed on the plan (found by OCR)
is within 0.6 m² of the unit's area (and the unit type words don't contradict). Unmatched plans stay
as project-level plans."""
import json, re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
props = json.loads((root/'data/properties_geo.json').read_text())
files = json.loads((root/'data/plan_files.json').read_text())
ocr = json.loads((root/'data/plan_text.json').read_text()) if (root/'data/plan_text.json').exists() else {}
intro = {**(json.loads((root/'data/intro_en_auto.json').read_text()) if (root/'data/intro_en_auto.json').exists() else {}), **json.loads((root/'data/intro_en.json').read_text())}
def areas(text):
    out = []
    for m in re.finditer(r'(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m\s*[²2]|M\s*[²2]|m²)', text):
        try: v = float(m.group(1).replace(',', '.'))
        except ValueError: continue
        if 12 <= v <= 700: out.append(v)
    # also bare decimals like "132,00" / "39.95" (plans often omit the unit)
    for m in re.finditer(r'(?<![\d.,])(\d{2,3}[.,]\d{2})(?![\d])', text):
        v = float(m.group(1).replace(',', '.'))
        if 12 <= v <= 700: out.append(v)
    return out
KW = {'garden': 'garden', 'cobertura': 'penthouse', 'penthouse': 'penthouse', 'duplex': 'duplex', 'studio': 'studio', 'loja': 'shop', 'double': 'double'}
def kinds(s): s = (s or '').lower(); return {v for k, v in KW.items() if k in s}
feat = json.loads((root/'data/features.json').read_text())
metro = json.loads((root/'data/metro.json').read_text()) if (root/'data/metro.json').exists() else {}
import unicodedata, difflib, collections
norm = lambda x: re.sub(r'[^a-z ]', '', unicodedata.normalize('NFKD', (x or '').lower()).encode('ascii', 'ignore').decode()).strip()
cnt = collections.Counter(p['neighborhood'] for p in props if p.get('neighborhood'))
CANON = {norm(n): n for n, c in cnt.items() if c >= 2 and not re.search(r'\d', n)}
CANON.update({norm(k): v for k, v in {'Barra Olimpica': 'Barra Olímpica', 'Recreio': 'Recreio dos Bandeirantes', 'Meier': 'Méier'}.items()})
def clean_hood(h, addr):
    n = norm(h)
    if n in CANON: return CANON[n]
    for k, v in sorted(CANON.items(), key=lambda kv: -len(kv[0])):
        if k and k in n: return v
    m = difflib.get_close_matches(n, list(CANON), n=1, cutoff=0.85)
    if m: return CANON[m[0]]
    na = norm(addr)
    for k, v in sorted(CANON.items(), key=lambda kv: -len(kv[0])):
        if len(k) > 4 and k in na: return v
    return None
hw = json.loads((root/'data/howwalkable.json').read_text()) if (root/'data/howwalkable.json').exists() else {}
air = json.loads((root/'data/airbnb.json').read_text()) if (root/'data/airbnb.json').exists() else {}
# Invexo figures contradicted by other sources when checked in Dec 2026 (portals / developer pages)
STALE = {
    'on-life-flamengo': 'Other sources: already delivered (Nov 2026), from R$ 715K (apto.vc)',
    'soul-rio-flamengo': 'Other sources: from R$ 688-910K, delivery 2028-2029',
    '23-paysandu-flamengo': 'QuintoAndar: units from R$ 1.1M, not R$ 504K',
    'residencial-peixoto-copacabana': 'Lopes lists it as still in structure stage, not ready',
    'icono-parque-flamengo': 'Price looks wrong (R$ 195K for 72 m2)',
    'selfie-copacabana': 'Appears to be Selfie Tech: built, from about R$ 1.2M (QuintoAndar)',
    'pratik-jardim-botanico': 'apto.vc lists it as already delivered; price on request',
    'soul-rio-ipanema': 'apto.vc: delivery Dec 2029, from R$ 1.93M',
    'ceu-laranjeiras': 'apto.vc: from R$ 678K, delivery Dec 2028',
    'soul-rio-gago-coutinho': 'Only one price source; brokers say delivery 2028-2029',
    'guima-botafogo': 'Botafogo (Rua Pinheiro Guimarães 83); construction not started, delivery about May 2029',
}
out = []; stats = dict(plans=0, matched=0, units=0, units_with_plan=0)
for p in props:
    if p['status'] == 'sold_out': continue
    plist = []
    for i, f in enumerate(p['floorplans'], 1):
        name = files.get(p['slug'], {}).get(str(i))
        if not name: continue
        text = ocr.get(f"{p['slug']}/{name}", '')
        plist.append({'src': f['full'], 'areas': areas(text), 'kinds': sorted(kinds(text)), 'units': []})
    for ui, u in enumerate(p['units']):
        if not u.get('area'): continue
        cands = [(abs(a - u['area']), pi) for pi, pl in enumerate(plist) for a in pl['areas'] if abs(a - u['area']) <= 0.6]
        for _, pi in sorted(cands)[:3]:
            uk, pk = kinds(u.get('type')), set(plist[pi]['kinds'])
            if uk and pk and not (uk & pk) and len(cands) > 1: continue
            if ui not in plist[pi]['units']: plist[pi]['units'].append(ui)
    stats['plans'] += len(plist); stats['matched'] += sum(1 for pl in plist if pl['units']); stats['units'] += len(p['units'])
    stats['units_with_plan'] += sum(1 for ui in range(len(p['units'])) if any(ui in pl['units'] for pl in plist))
    q = {k: p[k] for k in ('slug', 'name', 'url', 'image', 'neighborhood', 'city', 'address', 'works_type', 'total_units', 'delivery', 'from_price', 'status', 'units', 'units_available', 'units_sold', 'area_min', 'area_max', 'beds_min', 'beds_max', 'geo_precision')}
    q['builder'] = feat.get(p['slug'], {}).get('builder') or p.get('builder')
    q['neighborhood'] = clean_hood(p.get('neighborhood'), p.get('address')) or 'Other / not stated'
    q['coords'] = p['coords']; q['gallery'] = [g['thumb'] for g in p['gallery']]
    q['plans'] = [{'src': pl['src'], 'units': pl['units']} for pl in plist]
    f = feat.get(p['slug'], {})
    q['f'] = {k: bool(f.get(k)) for k in ('sea_view','lagoon_view','christ_view','sugarloaf_view','mountain_view','balcony','pool','gym','rooftop','near_beach','furnished','short_term_rental','pets')}
    q['f']['short_term_banned'] = bool(f.get('short_term_banned')); q['f']['pets_banned'] = bool(f.get('pets_banned'))
    q['building_floors'] = f.get('building_floors'); q['evidence'] = f.get('evidence', {})
    q['metro'] = metro.get(p['slug'])
    q['walk'] = hw.get(p['slug'])
    q['intro_en'] = intro.get(p['slug'], ''); 
    for u in q['units']:
        if u.get('price') is not None and u['price'] < 50000: u['price'] = None   # mis-parsed (e.g. per-night or '2.1M' written as 2.1)
    if q['from_price'] is not None and q['from_price'] < 50000: q['from_price'] = None
    a = air.get(p['slug'], {})
    for u in q['units']:
        bd = u.get('bedrooms'); isstudio = bool(re.search(r'studio', u.get('type') or '', re.I))
        cls = '0' if isstudio or bd == 0 else (str(int(min(bd, 4))) if bd else None)
        if cls and cls in a:
            e = dict(a[cls]); ref = {'0': 30, '1': 45, '2': 70, '3': 110, '4': 160}[cls]
            f = min(1.4, max(.6, (u['area'] / ref) ** .5)) if u.get('area') else 1   # revenue scales sub-linearly with size vs the typical listing of that bedroom count
            for k in ('rev', 'lo', 'hi'): e[k] = round(e[k] * f)
            e['f'] = round(f, 2); e['conf'] = e['r'] <= 1500 and e['n'] >= 15
            u['air'] = e
    if q['beds_min'] is not None and str(int(min(q['beds_min'], 4))) in a: q['air'] = {**a[str(int(min(q['beds_min'], 4)))], 'conf': a[str(int(min(q['beds_min'], 4)))]['r'] <= 1500 and a[str(int(min(q['beds_min'], 4)))]['n'] >= 15}
    if p['slug'] in STALE: q['stale'] = STALE[p['slug']]
    out.append(q)
(root/'public/properties.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
print(len(out), stats)
