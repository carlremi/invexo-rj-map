"""Step 1b: read every property page -> data/properties.json
Fetches each listing's detail page (cached in raw/details), parses the Ficha Técnica
(address, builder, units, delivery, from-price) and every unit-type table row
(type, price or VENDIDO, area, bedrooms, suites, parking) to decide what is still for sale."""
import json, re, html, pathlib, urllib.request
from html.parser import HTMLParser
root = pathlib.Path(__file__).resolve().parent.parent
(root/'raw/details').mkdir(parents=True, exist_ok=True)
def base_from_page(url):
    slug=url.rstrip('/').split('/')[-1]; f=root/f'raw/details/{slug}.html'
    if not f.exists(): f.write_bytes(urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})).read())
    h=f.read_text(encoding='utf8')
    nm=re.search(r'<h1[^>]*>(.*?)</h1>',h,re.S); im=re.search(r'property="og:image" content="([^"]+)"',h)
    ad=re.search(r'Endereço</span>\s*<span class="go-fact-value">(.*?)</span>',h,re.S)
    segs=[x.strip() for x in html.unescape(re.sub(r'<[^>]+>','',ad.group(1)) if ad else '').replace(' - ',', ').split(',') if x.strip()]
    segs=[x for x in segs if x.lower() not in ('rio de janeiro','rj','brasil')]
    hood=segs[-1] if len(segs)>1 or (segs and not re.search(r'\d|^(rua|av|avenida|estrada|travessa|praça|largo)\b',segs[0],re.I)) else None
    return {'name':html.unescape(re.sub(r'<[^>]+>','',nm.group(1))).strip() if nm else slug,'url':url,'city':'Rio de Janeiro','neighborhood':hood,
            'image':im.group(1) if im else None}
listings=[base_from_page(u.strip()) for u in (root/'raw/urls.txt').read_text().split() if u.strip()]

class P(HTMLParser):
    def __init__(s): super().__init__(); s.skip=0; s.tables=[]; s.cur=None; s.row=None; s.cell=None; s.lines=[]; s.buf=''
    def handle_starttag(s,t,a):
        if t in('script','style','noscript'): s.skip+=1
        if t=='table': s.cur=[]
        if t=='tr' and s.cur is not None: s.row=[]
        if t in('td','th') and s.row is not None: s.cell=''
        s.flush()
    def handle_endtag(s,t):
        if t in('script','style','noscript'): s.skip-=1
        if t in('td','th') and s.cell is not None: s.row.append(s.cell.strip()); s.cell=None
        if t=='tr' and s.row is not None: s.cur.append(s.row); s.row=None
        if t=='table' and s.cur is not None: s.tables.append(s.cur); s.cur=None
        s.flush()
    def handle_data(s,d):
        if s.skip: return
        s.buf+=d
        if s.cell is not None: s.cell+=d
    def flush(s):
        b=re.sub(r'\s+',' ',s.buf).strip()
        if b: s.lines.append(b)
        s.buf=''

def num(x):
    m = re.search(r'[\d.,]+', x or ''); 
    if not m: return None
    return float(m.group().replace('.','').replace(',','.'))
def brl(x):
    m = re.search(r'R\$\s*([\d.]+(?:,\d+)?)', x or '')
    return float(m.group(1).replace('.','').replace(',','.')) if m else None

out=[]
for l in listings:
    slug=l['url'].rstrip('/').split('/')[-1]
    f=root/f'raw/details/{slug}.html'
    if not f.exists():
        f.write_bytes(urllib.request.urlopen(urllib.request.Request(l['url'],headers={'User-Agent':'Mozilla/5.0'})).read())
    p=P(); p.feed(html.unescape(f.read_text(encoding='utf8')) if False else f.read_text(encoding='utf8')); p.flush()
    L=[html.unescape(x) for x in p.lines]
    def after(k):
        for i,x in enumerate(L):
            if x==k and i+1<len(L): return L[i+1]
    units=[]
    for t in p.tables:
        hdr=[html.unescape(h).lower() for h in t[0]] if t else []
        if not any('metragem' in h for h in hdr): continue
        for r in t[1:]:
            r=[html.unescape(c) for c in r]
            d=dict(zip(hdr,r))
            val=next((v for k,v in d.items() if k.startswith('valor')),'')
            sold=bool(re.search(r'vendid',val,re.I))
            units.append({'type':next((v for k,v in d.items() if k.startswith('tipo')),None),
                'status':'sold' if sold else 'available',
                'price':brl(val),'area':num(d.get('metragem')),
                'bedrooms':num(next((v for k,v in d.items() if k.startswith('quarto')),'')),
                'suites':num(next((v for k,v in d.items() if k.startswith('suíte')),'')),
                'parking':num(next((v for k,v in d.items() if k.startswith('vaga')),''))})
    i=next((i for i,x in enumerate(L) if x=='Investimento'),None)
    from_price=brl(' '.join(L[i:i+4])) if i is not None else None
    delivery=after('Previsão de Entrega')
    if delivery=='Investimento' or delivery in ('A partir de',): delivery=None
    meta_area=after('Metragem') or ''
    rng=[float(x.replace(',','.')) for x in re.findall(r'\d+(?:,\d+)?',meta_area)[:2]] if re.search(r'm²',meta_area) else []
    avail=[u for u in units if u['status']=='available']
    sold=[u for u in units if u['status']=='sold']
    if units and not avail: status='sold_out'
    elif avail or from_price: status='for_sale'
    else: status='unknown'
    areas=[u['area'] for u in units if u['area']] or rng
    beds=[u['bedrooms'] for u in avail if u['bedrooms']]
    raw=f.read_text(encoding='utf8')
    def media(kind):
        full=list(dict.fromkeys(re.findall(r'data-lightbox="%s"[^>]*?data-src="([^"]+)"'%kind,raw)))
        return [{'full':u,'thumb':re.sub(r'-scaled(\.\w+)$',r'\1',u)} for u in full]
    gallery,plans=media('gallery'),media('floorplans')
    j=next((k for k,x in enumerate(L) if x=='Ver Valores'),None)
    intro=L[j-1] if j else ''
    desc=next((x for x in L if len(x)>120 and slug.split('-')[0] in x.lower()), '')
    out.append({**l,'slug':slug,'address':after('Endereço'),'works_type':after('Tipo de Obra'),
        'total_units':(lambda v: int(v) if v and v.isdigit() else None)(after('Unidades')),
        'delivery':delivery,'from_price':from_price,'status':status,
        'units':units,'units_available':len(avail),'units_sold':len(sold),
        'area_min':min(areas) if areas else None,'area_max':max(areas) if areas else None,
        'beds_min':min(beds) if beds else None,'beds_max':max(beds) if beds else None,
        'summary':desc[:400],'intro_pt':intro,'gallery':gallery,'floorplans':plans})
(root/'data/properties.json').write_text(json.dumps(out,ensure_ascii=False,indent=1))
import collections
print(collections.Counter(o['status'] for o in out), 'no unit table:',sum(1 for o in out if not o['units']))
for o in out:
    if o['status']!='for_sale' or not o['units']: print(o['status'].ljust(9),o['slug'],len(o['units']),o['from_price'])
