import React, { useEffect, useMemo, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import { unitType, delivery as deliveryEn, works } from './i18n.js';

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN;

const stageOf = (d = '') => /pront/i.test(d) ? 'ready' : /lan[çc]amento|breve/i.test(d) || !d ? 'launch' : 'building';
const STAGE = { ready: ['Ready to move in', '#2f9e44'], launch: ['Launch / pre-launch', '#e8590c'], building: ['Under construction (future delivery)', '#7048e8'] };
const money = v => v == null ? 'Price on request' : v >= 1e6 ? `R$ ${(v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })}M` : `R$ ${Math.round(v / 1e3).toLocaleString('en-US')}K`;
const fmt = n => n == null ? '–' : (+n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const sqft = m2 => Math.round(m2 * 10.764).toLocaleString('en-US');
const rng = (a, b) => a == null ? null : a === b ? fmt(a) : `${fmt(a)}–${fmt(b)}`;
const beds = p => p.beds_min == null ? null : p.beds_min === p.beds_max ? `${p.beds_min} bd` : `${p.beds_min}–${p.beds_max} bd`;
const area = p => p.area_min == null ? null : `${rng(Math.round(p.area_min), Math.round(p.area_max))} m² (${sqft(p.area_min)}${p.area_max !== p.area_min ? '–' + sqft(p.area_max) : ''} sq ft)`;
const unitsLeft = p => p.units_available ? `${p.units_available} unit type${p.units_available > 1 ? 's' : ''} available${p.units_sold ? `, ${p.units_sold} sold` : ''}` : 'Units available';
const dateText = p => deliveryEn(p.delivery) ?? 'Not stated';
const COMMERCIAL = /upside/;

function Detail({ p, onClose, onZoom }) {
  const avail = p.units.filter(u => u.status === 'available'), sold = p.units.filter(u => u.status === 'sold');
  const photos = [p.image && { thumb: p.image, full: p.image }, ...p.gallery].filter(Boolean);
  return (
    <div className="detail">
      <button className="back" onClick={onClose}>← All listings</button>
      <img className="hero" src={photos[0]?.thumb} referrerPolicy="no-referrer" alt={p.name} onClick={() => onZoom(photos, 0)} />
      <h2>{p.name}</h2>
      <p className="badge">For sale · {unitsLeft(p)}</p>
      {COMMERCIAL.test(p.slug) && <p className="warn">Note: commercial building (offices and shops), not residential.</p>}
      <p className="addr">{p.address}, Rio de Janeiro{p.geo_precision === 'neighborhood' ? ' (map position approximate — neighborhood center)' : ''}</p>
      <dl>
        <dt>Price from</dt><dd>{p.from_price ? money(p.from_price) : 'On request'}</dd>
        <dt>Stage / delivery</dt><dd>{STAGE[stageOf(p.delivery)][0]}{p.delivery && stageOf(p.delivery) === 'building' ? ` · ${dateText(p)}` : ''}</dd>
        <dt>Size</dt><dd>{area(p) ?? '–'}</dd>
        <dt>Bedrooms</dt><dd>{beds(p) ?? '–'}</dd>
        <dt>Units in project</dt><dd>{p.total_units ?? '–'}</dd>
        <dt>Developer / builder</dt><dd>{p.builder ?? '–'}</dd>
        <dt>Project type</dt><dd>{works(p.works_type) ?? '–'}</dd>
      </dl>
      <p className="intro">{p.intro_en}</p>

      <h3>Available units ({avail.length || '—'})</h3>
      {avail.length ? <UnitTable units={avail} /> : <p className="muted">No unit-by-unit table on the source page; see ranges above.</p>}
      {sold.length > 0 && <><h3 className="muted">Already sold ({sold.length})</h3><UnitTable units={sold} /></>}

      <h3>Floor plans ({p.floorplans.length})</h3>
      {p.floorplans.length ? (
        <>
          <p className="muted small">The source site publishes plans per project, not per unit type — match them to the units above by size.</p>
          <div className="grid">{p.floorplans.map((f, i) => <img key={f.full} src={f.thumb} loading="lazy" referrerPolicy="no-referrer" alt={`Floor plan ${i + 1}`} onClick={() => onZoom(p.floorplans, i)} />)}</div>
        </>
      ) : <p className="muted">The source page has no floor plans published for this project.</p>}

      <h3>Photos & renders ({photos.length})</h3>
      <div className="grid">{photos.map((f, i) => <img key={f.full + i} src={f.thumb} loading="lazy" referrerPolicy="no-referrer" alt="" onClick={() => onZoom(photos, i)} />)}</div>
      <a className="src" href={p.url} target="_blank" rel="noopener">Original listing page (Portuguese) ↗</a>
    </div>
  );
}

function UnitTable({ units }) {
  return (
    <table className="ut"><thead><tr><th>Type</th><th>Area</th><th>Bd</th><th>Ste</th><th>Pk</th><th>Price</th></tr></thead>
      <tbody>{units.map((u, i) => <tr key={i} className={u.status}><td>{unitType(u.type)}</td><td>{fmt(u.area)} m²</td><td>{fmt(u.bedrooms)}</td><td>{fmt(u.suites)}</td><td>{fmt(u.parking)}</td>
        <td>{u.status === 'sold' ? 'Sold' : u.price ? money(u.price) : 'On request'}</td></tr>)}</tbody></table>
  );
}

const popupHtml = p => `<div class="pop">${p.image ? `<img src="${p.image}" referrerpolicy="no-referrer" alt=""/>` : ''}
  <h4>${p.name}</h4><p class="badge">For sale · ${unitsLeft(p)}</p>
  <p>${[beds(p), area(p)].filter(Boolean).join(' · ')}</p><p>${p.from_price ? 'From <b>' + money(p.from_price) + '</b>' : 'Price on request'}</p>
  <p class="muted">Click the listing in the sidebar for photos and floor plans</p></div>`;

export default function App() {
  const el = useRef(null), map = useRef(null), markers = useRef(new Map());
  const [all, setAll] = useState([]);
  const [q, setQ] = useState(''), [hood, setHood] = useState(''), [stage, setStage] = useState(''), [bd, setBd] = useState(''), [maxPrice, setMaxPrice] = useState('');
  const [sel, setSel] = useState(null), [zoom, setZoom] = useState(null);

  useEffect(() => {
    Promise.all([fetch('/properties.json').then(r => r.json()), fetch('/intro_en.json').then(r => r.json())])
      .then(([ps, en]) => setAll(ps.map(p => ({ ...p, intro_en: en[p.slug] }))));
  }, []);
  useEffect(() => {
    if (map.current) return;
    map.current = new mapboxgl.Map({ container: el.current, style: 'mapbox://styles/mapbox/light-v11', center: [-43.25, -22.95], zoom: 10.5 });
    map.current.addControl(new mapboxgl.NavigationControl());
  }, []);
  useEffect(() => {
    const k = e => { if (!zoom) return; if (e.key === 'Escape') setZoom(null); if (e.key === 'ArrowRight') setZoom(z => ({ ...z, i: (z.i + 1) % z.list.length })); if (e.key === 'ArrowLeft') setZoom(z => ({ ...z, i: (z.i - 1 + z.list.length) % z.list.length })); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [zoom]);

  const hoods = useMemo(() => [...new Set(all.map(p => p.neighborhood))].sort(), [all]);
  const shown = useMemo(() => all.filter(p => p.coords
    && `${p.name} ${p.neighborhood} ${p.builder} ${p.address}`.toLowerCase().includes(q.toLowerCase())
    && (!hood || p.neighborhood === hood) && (!stage || stageOf(p.delivery) === stage)
    && (!bd || p.units.some(u => u.status === 'available' && u.bedrooms >= +bd) || (!p.units.length && p.beds_max >= +bd))
    && (!maxPrice || (p.from_price && p.from_price <= +maxPrice))), [all, q, hood, stage, bd, maxPrice]);

  useEffect(() => {
    markers.current.forEach(m => m.remove()); markers.current.clear();
    shown.forEach(p => {
      const pin = document.createElement('div'); pin.className = 'pin'; pin.style.background = STAGE[stageOf(p.delivery)][1];
      pin.addEventListener('click', () => setSel(p.url));
      markers.current.set(p.url, new mapboxgl.Marker({ element: pin }).setLngLat(p.coords)
        .setPopup(new mapboxgl.Popup({ offset: 14, maxWidth: '300px' }).setHTML(popupHtml(p))).addTo(map.current));
    });
    if (shown.length && shown.length < all.length) { const b = new mapboxgl.LngLatBounds(); shown.forEach(p => b.extend(p.coords)); map.current.fitBounds(b, { padding: 80, maxZoom: 14 }); }
  }, [shown]);

  useEffect(() => {
    markers.current.forEach((m, url) => m.getElement().classList.toggle('on', url === sel));
    const p = all.find(x => x.url === sel), m = markers.current.get(sel);
    if (p && m) { map.current.flyTo({ center: p.coords, zoom: Math.max(map.current.getZoom(), 14) }); if (!m.getPopup().isOpen()) m.togglePopup(); }
  }, [sel]);

  const selected = all.find(p => p.url === sel);
  return (
    <div className="app">
      <aside className="side">
        {selected ? <Detail p={selected} onClose={() => setSel(null)} onZoom={(list, i) => setZoom({ list, i })} /> : <>
          <h1>Rio de Janeiro — new developments for sale</h1>
          <div className="sub">{shown.length} of {all.length} developments with units for sale · source: lancamento.invexo.com.br/rj (each listing's own page, translated from Portuguese)</div>
          <input placeholder="Search name, neighborhood, developer, street…" value={q} onChange={e => setQ(e.target.value)} />
          <div className="filters">
            <select value={hood} onChange={e => setHood(e.target.value)}><option value="">All neighborhoods</option>{hoods.map(h => <option key={h}>{h}</option>)}</select>
            <select value={stage} onChange={e => setStage(e.target.value)}><option value="">Any stage</option>{Object.entries(STAGE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
            <select value={bd} onChange={e => setBd(e.target.value)}><option value="">Bedrooms</option>{[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}+ bedrooms</option>)}</select>
            <select value={maxPrice} onChange={e => setMaxPrice(e.target.value)}><option value="">Max price</option>{[500e3, 1e6, 2e6, 3e6, 6e6].map(n => <option key={n} value={n}>up to {money(n)}</option>)}</select>
          </div>
          <div className="legend">{Object.values(STAGE).map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>
          <div className="list">
            {shown.map(p => (
              <div key={p.url} className="item" onClick={() => setSel(p.url)}>
                <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                <div><b>{p.name}</b><small>{p.neighborhood} · {p.address}</small><small>{[beds(p), area(p)].filter(Boolean).join(' · ')}</small>
                  <small>{p.from_price ? 'From ' + money(p.from_price) : 'Price on request'} · {p.floorplans.length} floor plans · {p.gallery.length} photos</small><small className="badge">For sale · {unitsLeft(p)}</small></div>
              </div>
            ))}
          </div>
        </>}
      </aside>
      <div id="map" ref={el} />
      {zoom && <div className="lightbox" onClick={() => setZoom(null)}>
        <img src={zoom.list[zoom.i].full} referrerPolicy="no-referrer" alt="" onClick={e => e.stopPropagation()} />
        <span className="count">{zoom.i + 1} / {zoom.list.length} · ←/→ to browse, Esc to close</span></div>}
    </div>
  );
}
