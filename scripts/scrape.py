"""Step 1 (data collection): parse raw/rj-page1.html -> data/listings.json"""
import re, json, html, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
h = (root/'raw/rj-page1.html').read_text(encoding='utf8')
out = []
for card in re.findall(r'<article class="s-c">(.*?)</article>', h, re.S):
    g = lambda p: (m := re.search(p, card, re.S)) and html.unescape(re.sub(r'<[^>]+>', ' ', m.group(1))).strip()
    img = re.search(r'data-src="([^"]+)"', card)
    out.append({
        'name': g(r'class="s-t"><a[^>]*>(.*?)</a>'),
        'url': re.search(r'class="s-t"><a href="([^"]+)"', card).group(1),
        'city': g(r'Cidade:</span>(.*?)</p>'),
        'neighborhood': g(r'Bairro:</span>(.*?)</p>'),
        'price': g(r'class="s-pr[^"]*">(.*?)</p>'),
        'specs': [html.unescape(x) for x in re.findall(r'<span>(.*?)</span>', (re.search(r'class="s-sp">(.*?)</p>', card, re.S) or [0,''])[1])],
        'builder': g(r'class="s-by">(.*?)</p>'),
        'tag': g(r'class="s-tag"><i>(.*?)</i>'),
        'image': img.group(1) if img else None,
    })
(root/'data').mkdir(exist_ok=True)
(root/'data/listings.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(len(out), 'listings')
