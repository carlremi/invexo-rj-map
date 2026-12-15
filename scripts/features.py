"""Step 1c: extract filterable features from each listing page's own text (Portuguese keyword rules)
-> data/features.json.  Only the project's own sections are read (h1 .. 'Últimos lançamentos')."""
import re, html, json, pathlib, glob
root = pathlib.Path(__file__).resolve().parent.parent
def body_text(f):
    h = open(f, encoding='utf8').read()
    h = re.sub(r'<(script|style|noscript)[^>]*>.*?</\1>', '', h, flags=re.S)
    i = h.find('<h1'); j = h.find('Últimos lançamentos', i)
    h = h[i:j if j > 0 else None]
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', h)))
V = r'(?:vista|vistas|vista\s+(?:livre|panor[âa]mica|privilegiada|deslumbrante|incr[ií]vel))'
def view(words): return re.compile(rf'\bvistas?\b[^.;]{{0,40}}?\b(?:{words})\b|\b(?:{words})\b[^.;]{{0,12}}\bvistas?\b|voltad[ao]s?\s+(?:para|ao)\s+(?:o|a|os|as)?\s*(?:{words})\b|frente\s+(?:para\s+)?(?:o|a)\s+(?:{words})\b', re.I)
RULES = {
  'sea_view':      view(r'mar|oceano|oce[âa]nica|praia|orla|atl[âa]ntico'),
  'lagoon_view':   view(r'lagoa|lagoon'),
  'christ_view':   view(r'cristo(?: redentor)?'),
  'sugarloaf_view':view(r'p[ãa]o de a[çc][úu]car|bondinho'),
  'mountain_view': view(r'montanha|montanhas|serra|floresta|mata|corcovado|pedra da g[áa]vea|dois irm[ãa]os|morro|morros'),
  'balcony':       re.compile(r'\b(?:varanda|varandas|sacada|sacadas|terra[çc]o|terra[çc]os|rooftop privativo)\b', re.I),
  'pool':          re.compile(r'\b(?:piscina|piscinas)\b', re.I),
  'gym':           re.compile(r'\b(?:academia|fitness|gin[áa]sio)\b', re.I),
  'rooftop':       re.compile(r'\brooftop\b|\bcobertura coletiva\b|\bsolarium\b|\bsol[áa]rio\b', re.I),
  'short_term_rental': re.compile(r'airbnb|loca[çc][ãa]o (?:por|de) (?:curta )?temporada|aluguel (?:por|de) (?:curta )?temporada|curta temporada|short[\s-]?stay|hospedagem|renda com (?:aluguel|loca)|(?:para|de) investimento e (?:loca|renda)|loca[çc][ãa]o qualificada|studios? .{0,40}(?:loca[çc][ãa]o|aluguel)|vocacion\w+ para (?:loca|renda)', re.I),
  'short_term_banned': re.compile(r'(?:proib|veda|n[ãa]o (?:[ée] )?permit|n[ãa]o (?:[ée] )?autoriz)\w*[^.]{0,60}(?:temporada|airbnb|curta dura[çc][ãa]o)|(?:temporada|airbnb)[^.]{0,40}(?:proibid|vedad|n[ãa]o (?:[ée] )?permit)', re.I),
  'pets':          re.compile(r'pet[\s-]?friendly|pet[\s-]?place|pet[\s-]?care|pet[\s-]?shop|pet[\s-]?spa|pet[\s-]?wash|espa[çc]o pet|\bpet\b(?! shop)|dog[\s-]?(?:park|wash|place|friendly)|(?:aceita|permite|libera)\w*\s+(?:pets?|animais|c[ãa]es|cachorros)|(?:pets?|animais|c[ãa]es|cachorros)\s+(?:permitid|aceit|liberad|bem[\s-]vind)', re.I),
  'pets_banned':   re.compile(r'(?:n[ãa]o (?:[ée] )?(?:permit|aceit)\w*|proib\w*|veda\w*)[^.]{0,40}(?:animais|pets?|c[ãa]es|cachorr)', re.I),
  'near_beach':    re.compile(r'quadra da praia|\d+\s*(?:m|metros)\s+da\s+(?:praia|orla)|(?:poucos|alguns)\s+(?:metros|passos)\s+da\s+(?:praia|orla)|minutos?\s+(?:a\s+p[ée]\s+)?da\s+praia|minutos?\s+a\s+p[ée]\s+d[ao]\s+(?:praia|orla)|frente\s+(?:para\s+)?o\s+mar|p[ée]\s+na\s+areia', re.I),
  'furnished':     re.compile(r'\bmobiliad[oa]s?\b|\bdecorad[oa]s?\b', re.I),
}
out = {}
for f in glob.glob(str(root/'raw/details/*.html')):
    slug = pathlib.Path(f).stem; t = body_text(f)
    d = {k: bool(r.search(t)) for k, r in RULES.items()}
    ev = {}
    for k in ('short_term_rental','pets','short_term_banned','pets_banned'):
        m = RULES[k].search(t)
        if m: ev[k] = t[max(0, m.start()-60):m.end()+60].strip()
    for k in ('sea_view', 'lagoon_view', 'christ_view', 'sugarloaf_view', 'mountain_view', 'balcony', 'near_beach'):
        m = RULES[k].search(t)
        if m: ev[k] = t[max(0, m.start()-50):m.end()+50].strip()
    fl = [int(x) for x in re.findall(r'(\d{1,2})\s*(?:pavimentos|andares)\b(?!\s*tipo)', t) if 2 <= int(x) <= 70]
    fl += [int(x) for x in re.findall(r'(\d{1,2})\s*(?:pavimentos|andares)\s*tipo', t) if 2 <= int(x) <= 70]
    raw = open(f, encoding='utf8').read()
    mb = re.search(r'Construtora</span>\s*<span class="go-fact-value">(.*?)</span>', raw, re.S)
    d['builder'] = html.unescape(re.sub(r'<[^>]+>', '', mb.group(1))).strip() if mb else None
    d['building_floors'] = max(fl) if fl else None
    d['evidence'] = ev
    out[slug] = d
(root/'data/features.json').write_text(json.dumps(out, ensure_ascii=False))
import collections
c = collections.Counter(k for d in out.values() for k, v in d.items() if v is True)
print(len(out), dict(c), 'floors known', sum(1 for d in out.values() if d['building_floors']))
for k in ('sea_view', 'balcony'):
    for s in list(out)[:400]:
        if out[s]['evidence'].get(k): print(k, '|', s, '|', out[s]['evidence'][k]); break
