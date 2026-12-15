import React, { useEffect, useMemo, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN;

const stageOf = (d = '') => /pront/i.test(d) ? 'ready' : /lan[çc]amento|breve/i.test(d) || !d ? 'launch' : 'building';
const STAGE = { ready: ['Pronto para morar', '#2f9e44'], launch: ['Lançamento', '#e8590c'], building: ['Em obras / entrega futura', '#7048e8'] };
const brl = v => v == null ? 'Consulte valores' : v >= 1e6 ? `R$ ${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mi` : `R$ ${Math.round(v / 1e3).toLocaleString('pt-BR')} mil`;
const rng = (a, b, u = '') => a == null ? null : a === b ? `${a}${u}` : `${a}–${b}${u}`;
const num = n => String(n).replace('.', ',');
const specLine = p => [rng(p.beds_min, p.beds_max, ' qts'), p.area_min != null ? `${num(Math.round(p.area_min))}${p.area_max !== p.area_min ? '–' + num(Math.round(p.area_max)) : ''} m²` : null].filter(Boolean).join(' · ');
const saleBadge = p => p.units_sold ? `À venda · ${p.units_available} ${p.units_available === 1 ? 'tipologia restante' : 'tipologias restantes'} (${p.units_sold} vendida${p.units_sold > 1 ? 's' : ''})` : p.units_available ? `À venda · ${p.units_available} ${p.units_available === 1 ? 'tipologia disponível' : 'tipologias disponíveis'}` : 'À venda';

function unitsTable(p) {
  if (!p.units.length) return '';
  const rows = p.units.map(u => `<tr class="${u.status}"><td>${u.type ?? ''}</td><td>${num(u.area ?? '–')} m²</td><td>${u.bedrooms ?? '–'}</td><td>${u.suites ?? '–'}</td><td>${u.parking ?? '–'}</td><td>${u.status === 'sold' ? 'Vendido' : u.price ? brl(u.price) : 'Consulte'}</td></tr>`).join('');
  return `<table class="ut"><tr><th>Tipo</th><th>Área</th><th>Qts</th><th>Suí</th><th>Vg</th><th>Valor</th></tr>${rows}</table>`;
}
const popupHtml = p => `<div class="pop">${p.image ? `<img src="${p.image}" alt=""/>` : ''}
  <h4>${p.name}</h4><p class="badge">${saleBadge(p)}</p>
  <p><b>${STAGE[stageOf(p.delivery)][0]}</b>${p.delivery && !/lan[çc]amento|pront/i.test(p.delivery) ? ` · entrega ${p.delivery}` : ''}</p>
  <p>${p.address ?? ''}</p><p>${p.builder ? 'Construtora/Incorp.: ' + p.builder : ''}${p.total_units ? ` · ${p.total_units} unidades no empreendimento` : ''}</p>
  <p>${p.from_price ? 'A partir de <b>' + brl(p.from_price) + '</b>' : 'Valores sob consulta'}</p>${unitsTable(p)}
  ${p.geo_precision === 'neighborhood' ? '<p class="warn">Posição aproximada (centro do bairro)</p>' : ''}
  <a href="${p.url}" target="_blank" rel="noopener">Ver página do lançamento ↗</a></div>`;

export default function App() {
  const el = useRef(null), map = useRef(null), markers = useRef(new Map());
  const [all, setAll] = useState([]);
  const [q, setQ] = useState(''), [hood, setHood] = useState(''), [stage, setStage] = useState(''), [beds, setBeds] = useState(''), [maxPrice, setMaxPrice] = useState('');
  const [sel, setSel] = useState(null);

  useEffect(() => { fetch('/properties.json').then(r => r.json()).then(setAll); }, []);
  useEffect(() => {
    if (map.current) return;
    map.current = new mapboxgl.Map({ container: el.current, style: 'mapbox://styles/mapbox/light-v11', center: [-43.25, -22.95], zoom: 10.5 });
    map.current.addControl(new mapboxgl.NavigationControl());
  }, []);

  const hoods = useMemo(() => [...new Set(all.map(p => p.neighborhood))].sort(), [all]);
  const shown = useMemo(() => all.filter(p => p.coords
    && `${p.name} ${p.neighborhood} ${p.builder} ${p.address}`.toLowerCase().includes(q.toLowerCase())
    && (!hood || p.neighborhood === hood) && (!stage || stageOf(p.delivery) === stage)
    && (!beds || p.units.some(u => u.status === 'available' && u.bedrooms >= +beds) || (!p.units.length && p.beds_max >= +beds))
    && (!maxPrice || (p.from_price && p.from_price <= +maxPrice))), [all, q, hood, stage, beds, maxPrice]);

  useEffect(() => {
    markers.current.forEach(m => m.remove()); markers.current.clear();
    shown.forEach(p => {
      const pin = document.createElement('div'); pin.className = 'pin'; pin.style.background = STAGE[stageOf(p.delivery)][1];
      pin.addEventListener('click', () => setSel(p.url));
      markers.current.set(p.url, new mapboxgl.Marker({ element: pin }).setLngLat(p.coords)
        .setPopup(new mapboxgl.Popup({ offset: 14, maxWidth: '340px' }).setHTML(popupHtml(p))).addTo(map.current));
    });
    if (shown.length && shown.length < all.length) {
      const b = new mapboxgl.LngLatBounds(); shown.forEach(p => b.extend(p.coords)); map.current.fitBounds(b, { padding: 80, maxZoom: 14 });
    }
  }, [shown]);

  useEffect(() => {
    markers.current.forEach((m, url) => m.getElement().classList.toggle('on', url === sel));
    const p = all.find(x => x.url === sel), m = markers.current.get(sel);
    if (p && m) { map.current.flyTo({ center: p.coords, zoom: Math.max(map.current.getZoom(), 14) }); if (!m.getPopup().isOpen()) m.togglePopup(); }
  }, [sel]);

  return (
    <div className="app">
      <aside className="side">
        <h1>Lançamentos RJ — à venda</h1>
        <div className="sub">{shown.length} de {all.length} empreendimentos com unidades à venda · fonte: lancamento.invexo.com.br/rj (página de cada imóvel)</div>
        <input placeholder="Buscar nome, bairro, construtora, rua…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="filters">
          <select value={hood} onChange={e => setHood(e.target.value)}><option value="">Todos os bairros</option>{hoods.map(h => <option key={h}>{h}</option>)}</select>
          <select value={stage} onChange={e => setStage(e.target.value)}><option value="">Qualquer fase</option>{Object.entries(STAGE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
          <select value={beds} onChange={e => setBeds(e.target.value)}><option value="">Quartos</option>{[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}+ quartos</option>)}</select>
          <select value={maxPrice} onChange={e => setMaxPrice(e.target.value)}><option value="">Preço máx.</option>{[500e3, 1e6, 2e6, 3e6, 6e6].map(n => <option key={n} value={n}>até {brl(n)}</option>)}</select>
        </div>
        <div className="legend">{Object.values(STAGE).map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>
        <div className="list">
          {shown.map(p => (
            <div key={p.url} className={'item' + (p.url === sel ? ' on' : '')} onClick={() => setSel(p.url)}>
              <img src={p.image} alt="" loading="lazy" />
              <div><b>{p.name}</b><small>{p.neighborhood} · {p.address}</small><small>{specLine(p)} · {p.from_price ? 'a partir de ' + brl(p.from_price) : 'sob consulta'}</small><small className="badge">{saleBadge(p)}</small></div>
            </div>
          ))}
        </div>
      </aside>
      <div id="map" ref={el} />
    </div>
  );
}
