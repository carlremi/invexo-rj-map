"""Offline PT->EN (argostranslate) for listing intros that have no hand translation -> data/intro_en_auto.json"""
import json, re, pathlib, sys
import argostranslate.translate as t
root = pathlib.Path(__file__).resolve().parent.parent
props = json.loads((root/'data/properties.json').read_text())
manual = json.loads((root/'data/intro_en.json').read_text())
out = {}
for i, p in enumerate(props):
    if p['slug'] in manual or not p.get('intro_pt'): continue
    txt = re.sub(r'\s+', ' ', p['intro_pt']).strip(' ,')
    en = t.translate(txt, 'pt', 'en')
    out[p['slug']] = re.sub(r'(\d)\s*m2\b', r'\1 m²', en).replace('m2', 'm²')
    if i % 50 == 0: print(i, flush=True)
(root/'data/intro_en_auto.json').write_text(json.dumps(out, ensure_ascii=False, indent=0))
print('translated', len(out))
