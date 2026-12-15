import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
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

// ---------- affordability model ----------
const MON = { janeiro: 1, fevereiro: 2, 'março': 3, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
const monthsToKeys = (d, def) => {
  if (/pront/i.test(d ?? '')) return 0;
  const now = new Date(), cur = now.getFullYear() * 12 + now.getMonth();
  let m = /([A-Za-zçÇ]+)\s*\/?\s*(20\d\d)/.exec(d ?? '');
  if (m && MON[m[1].toLowerCase()]) return Math.max(0, +m[2] * 12 + MON[m[1].toLowerCase()] - 1 - cur);
  m = /^\s*(?:\d{1,2}\/)?(20\d\d)\s*$/.exec(d ?? ''); if (m) return Math.max(0, +m[1] * 12 + 11 - cur);
  return +def;
};
// Can this price be bought with: cash at signing + monthly budget (paid during works, then as the mortgage)?
function afford(p, u, F) {
  const P = u ? u.price : p.from_price; if (!P) return null;
  const M = monthsToKeys(p.delivery, F.defM), fx = +F.fx || 5.76, r = F.rate / 1200, n = F.termY * 12;
  const f = r / (1 - Math.pow(1 + r, -n)), cap = F.payUsd * fx, cash = (F.dpUsd + F.payUsd * M) * fx;
  const Lmax = cap / f;
  const s = F.share !== '' ? Math.max(.2, +F.share / 100) : Math.max(.2, 1 - Lmax / P);   // share paid before keys (bank finances at most 80%)
  const loan = P * (1 - s), pmt = loan * f;
  const need = s * P + P * F.closePct / 100 + s * P * (F.inccPct / 100) * (M / 12) / 2;
  return { ok: pmt <= cap * 1.001 && need <= cash, s, M, need: need / fx, cash: cash / fx, pmt: pmt / fx, loan };
}
function AffordLine({ p, u, F }) {
  if (!F.afford) return null;
  const a = afford(p, u, F); if (!a) return null;
  return <div className="cfit">✔ Fits: {Math.round(a.s * 100)}% before keys · need ≈ US${Math.round(a.need).toLocaleString('en-US')} of your ≈ US${Math.round(a.cash).toLocaleString('en-US')} ({a.M ? `${a.M} mo to keys` : 'ready'}) · mortgage ≈ US${Math.round(a.pmt)}/mo</div>;
}
// ---------- filters ----------
const PMAX = 40e6;
const toPrice = v => v <= 0 ? 0 : v >= 100 ? PMAX : Math.round(Math.pow(PMAX / 50e3, v / 100) * 50e3 / 5e3) * 5e3;   // log slider 0-100 -> R$ 50K .. 40M
const toPos = p => p <= 50e3 ? 0 : Math.min(100, Math.round(100 * Math.log(p / 50e3) / Math.log(PMAX / 50e3)));
const DEFAULT_F = { q: '', hood: [], city: [], stage: [], bd: '', pmin: 0, pmax: PMAX, pOnReq: true, areaMin: '', floorsMin: '', floorsMax: '', levels: [], kind: '', views: [], viewMode: 'and', balcony: false, airbnb: false, pets: false, amen: [], metroMax: 31, walkMin: 0, afford: false, dpUsd: 30000, payUsd: 750, fx: 5.76, rate: 11.49, termY: 35, closePct: 4.6, inccPct: 6, defM: 30, share: '', bdMax: '', yieldMin: '', revMin: '' };
const GROUP = t => /cobertura|penthouse/i.test(t ?? '') ? 'penthouse' : /garden|casa/i.test(t ?? '') ? 'garden' : /studio/i.test(t ?? '') ? 'studio' : /loja|sala comercial/i.test(t ?? '') ? 'commercial' : /duplex/i.test(t ?? '') ? 'duplex' : 'apartment';
// Unit-level criteria (bedrooms, price, size, type, level) must ALL be met by the SAME unit.
const airOf = (p, u) => u ? u.air : p.air;
const yieldOf = (p, u) => { const a = airOf(p, u), pr = u ? u.price : p.from_price; const y = a && pr ? a.rev / pr * 100 : null; return y != null && y <= 25 ? y : null; };   // >25% means the listed price is not a real unit price
const unitFilterOn = F => !!(F.afford || F.bdMax || F.yieldMin || F.revMin || F.bd || F.areaMin || F.kind || F.levels.length || F.pmin > 0 || F.pmax < PMAX || !F.pOnReq);
function matchUnits(p, F) {
  const live = p.units.filter(u => u.status === 'available'), pool = live.length ? live : p.units.filter(u => u.status !== 'sold');
  if (!pool.length) {   // no unit table: fall back to the project's ranges
    if (F.bd && !(p.beds_max >= +F.bd)) return null;
    if (F.bdMax && !(p.beds_min <= +F.bdMax)) return null;
    if (F.areaMin && !((p.area_max ?? 0) >= +F.areaMin)) return null;
    if (F.kind || F.levels.length) return null;
    if (F.revMin && !((p.air?.rev ?? 0) >= +F.revMin * 1000)) return null;
    if (F.yieldMin && !((yieldOf(p, null) ?? -1) >= +F.yieldMin)) return null;
    const pr = p.from_price; if (pr == null ? !F.pOnReq : (pr < F.pmin || pr > F.pmax)) return null;
    if (F.afford && !afford(p, null, F)?.ok) return null;
    return [];
  }
  const ok = pool.filter(u => {
    if (F.bd && !(u.bedrooms >= +F.bd)) return false;
    if (F.bdMax && !(u.bedrooms <= +F.bdMax)) return false;
    if (F.areaMin && !(u.area >= +F.areaMin)) return false;
    if (F.kind && GROUP(u.type) !== F.kind) return false;
    if (F.revMin && !((u.air?.rev ?? 0) >= +F.revMin * 1000)) return false;
    if (F.afford && !afford(p, u, F)?.ok) return false;
    if (F.yieldMin && !((yieldOf(p, u) ?? -1) >= +F.yieldMin)) return false;
    if (F.levels.length && !F.levels.includes(GROUP(u.type))) return false;
    if (u.price == null ? !F.pOnReq : (u.price < F.pmin || u.price > F.pmax)) return false;
    return true;
  });
  return ok.length ? ok : null;
}
const matchedUnits = (p, F) => unitFilterOn(F) ? (matchUnits(p, F) ?? []) : [];
const priceOf = (p, F) => { const all = matchedUnits(p, F); if (!all.length) return p.from_price; const m = all.filter(u => u.price != null); return m.length ? Math.min(...m.map(u => u.price)) : null; };
function matches(p, F) {
  const t = `${p.name} ${p.neighborhood} ${p.builder} ${p.address}`.toLowerCase();
  if (F.q && !t.includes(F.q.toLowerCase())) return false;
  if (F.hood.length && !F.hood.includes(p.neighborhood)) return false;
  if (F.city.length && !F.city.includes(p.city)) return false;
  if (F.stage.length && !F.stage.includes(stageOf(p.delivery))) return false;
  if (!matchUnits(p, F)) return false;
  if (F.floorsMin && !(p.building_floors >= +F.floorsMin)) return false;
  if (F.floorsMax && !(p.building_floors <= +F.floorsMax)) return false;
  if (F.views.length && !(F.viewMode === 'or' ? F.views.some(v => p.f[v]) : F.views.every(v => p.f[v]))) return false;
  if (F.balcony && !p.f.balcony) return false;
  if (F.airbnb && !(p.f.short_term_rental && !p.f.short_term_banned)) return false;
  if (F.pets && !(p.f.pets && !p.f.pets_banned)) return false;
  if (F.amen.length && !F.amen.every(a => p.f[a])) return false;
  if (F.walkMin && !(p.walk?.score >= F.walkMin)) return false;
  if (F.metroMax <= 30 && !(p.metro && p.metro.min <= F.metroMax)) return false;
  return true;
}
const toggle = (arr, v) => arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v];
function CheckList({ title, items, sel, onChange, searchable }) {
  const [q, setQ] = useState('');
  const shown = items.filter(([n]) => n.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="cl">
      <div className="clh"><b>{title}{sel.length ? ` (${sel.length})` : ''}</b>
        <span><button className="fbtn link" onClick={() => onChange(shown.map(([n]) => n))}>All</button><button className="fbtn link" onClick={() => onChange([])}>None</button></span></div>
      {searchable && <input type="text" placeholder={`Find ${title.toLowerCase()}…`} value={q} onChange={e => setQ(e.target.value)} />}
      <div className="clb">{shown.map(([n, c]) => <label key={n} className="chk"><input type="checkbox" checked={sel.includes(n)} onChange={() => onChange(toggle(sel, n))} />{n} <span className="muted">({c})</span></label>)}</div>
    </div>);
}
const PillCtx = createContext(null);
// defined at module level so it keeps its identity between renders (inputs inside keep focus while typing)
function Pill({ id, label, keys, children, wide }) {
  const { F, setF, openK, setOpenK } = useContext(PillCtx);
  const on = keys.some(k => JSON.stringify(F[k]) !== JSON.stringify(DEFAULT_F[k]));
  return (
    <div className="pillwrap">
      <button className={'pill' + (on ? ' on' : '') + (openK === id ? ' open' : '')} onClick={() => setOpenK(openK === id ? null : id)}>{label} ▾</button>
      {openK === id && <div className={'pop2' + (wide ? ' wide' : '')}>{children}<div className="pfoot"><button className="fbtn link" onClick={() => setF(f => ({ ...f, ...Object.fromEntries(keys.map(k => [k, DEFAULT_F[k]])) }))}>Clear</button><button className="fbtn done" onClick={() => setOpenK(null)}>Done</button></div></div>}
    </div>);
}

function Topbar({ F, setF, hoods, cities }) {
  const [openK, setOpenK] = useState(null);
  const ref = useRef(null);
  useEffect(() => { const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpenK(null); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  const set = (k, v) => setF(f => ({ ...f, [k]: v }));
  const Chk = ({ k, v, label }) => <label className="chk"><input type="checkbox" checked={F[k].includes(v)} onChange={() => set(k, toggle(F[k], v))} />{label}</label>;
  const Bool = ({ k, label }) => <label className="chk"><input type="checkbox" checked={F[k]} onChange={e => set(k, e.target.checked)} />{label}</label>;
  const isOn = ks => ks.some(k => JSON.stringify(F[k]) !== JSON.stringify(DEFAULT_F[k]));
  const nOn = Object.keys(DEFAULT_F).filter(k => k !== 'q' && JSON.stringify(F[k]) !== JSON.stringify(DEFAULT_F[k])).length;
  const priceLabel = F.pmin > 0 || F.pmax < PMAX ? `${money(F.pmin || 0)} – ${F.pmax >= PMAX ? 'any' : money(F.pmax)}` : 'Price';
  return (
    <PillCtx.Provider value={{ F, setF, openK, setOpenK }}><header className="top" ref={ref}>
      <div className="brand">Rio<b>Launches</b></div>
      <input className="tsearch" placeholder="Search name, neighborhood, developer, street…" value={F.q} onChange={e => set('q', e.target.value)} />
      <div className="pills">
        <Pill id="afford" label={F.afford ? `Affordability · US$${(F.dpUsd / 1000).toFixed(0)}K + $${F.payUsd}/mo` : 'Affordability'} keys={['afford', 'dpUsd', 'payUsd', 'fx', 'rate', 'termY', 'closePct', 'inccPct', 'defM', 'share']} wide>
          <label className="chk big"><input type="checkbox" checked={F.afford} onChange={e => set('afford', e.target.checked)} /><b>Show only what works for me</b></label>
          <label className="small">Cash I can put in at signing (US$)</label>
          <div className="prow"><input type="number" value={F.dpUsd} onChange={e => set('dpUsd', +e.target.value || 0)} />{[20000, 25000, 30000].map(v => <button key={v} className="fbtn" onClick={() => set('dpUsd', v)}>{v / 1000}K</button>)}</div>
          <input type="range" min="0" max="150000" step="1000" value={F.dpUsd} onChange={e => set('dpUsd', +e.target.value)} />
          <label className="small">Monthly payment I can afford (US$/mo): construction installments, then the mortgage</label>
          <div className="prow"><input type="number" value={F.payUsd} onChange={e => set('payUsd', +e.target.value || 0)} /></div>
          <input type="range" min="100" max="5000" step="50" value={F.payUsd} onChange={e => set('payUsd', +e.target.value)} />
          <div className="small muted">Works = your cash by delivery (signing + monthly × months to keys) covers the pre-keys payments + closing costs, and the bank loan for the rest has a payment ≤ your monthly number.</div>
          <details><summary className="small">Assumptions (editable)</summary>
            <div className="agrid">
              <label>R$ per US$<input type="number" step="0.01" value={F.fx} onChange={e => set('fx', +e.target.value || 5.76)} /></label>
              <label>Mortgage rate %/yr<input type="number" step="0.1" value={F.rate} onChange={e => set('rate', +e.target.value || 0.1)} /></label>
              <label>Mortgage term (yrs)<input type="number" value={F.termY} onChange={e => set('termY', +e.target.value || 1)} /></label>
              <label>Closing costs % (ITBI 3% + registry)<input type="number" step="0.1" value={F.closePct} onChange={e => set('closePct', +e.target.value || 0)} /></label>
              <label>Index drift %/yr on installments<input type="number" step="0.1" value={F.inccPct} onChange={e => set('inccPct', +e.target.value || 0)} /></label>
              <label>Months to keys if date unknown<input type="number" value={F.defM} onChange={e => set('defM', +e.target.value || 0)} /></label>
              <label>Developer’s pre-keys share % (blank = lowest that fits)<input type="number" value={F.share} onChange={e => set('share', e.target.value)} /></label>
            </div>
            <div className="small muted">Defaults: Caixa-style rate ~11.5% + TR, 35 yrs, max 80% financed, construction index about 6%/yr. Replace with the developer’s and bank’s real numbers.</div></details>
        </Pill>
        <Pill id="status" label={F.stage.length ? `Status · ${F.stage.length}` : 'Status'} keys={['stage']}>
          {Object.entries(STAGE).map(([k, [l, c]]) => <label key={k} className="chk big"><input type="checkbox" checked={F.stage.includes(k)} onChange={() => set('stage', toggle(F.stage, k))} /><i className="dot" style={{ background: c }} />{l}</label>)}
        </Pill>
        <Pill id="price" label={priceLabel} keys={['pmin', 'pmax', 'pOnReq']}>
          <div className="prow"><input type="number" placeholder="Min R$" value={F.pmin === 0 ? '' : F.pmin} onChange={e => set('pmin', +e.target.value || 0)} /><span>–</span><input type="number" placeholder="Max R$" value={F.pmax >= PMAX ? '' : F.pmax} onChange={e => set('pmax', +e.target.value || PMAX)} /></div>
          <input type="range" min="0" max="100" value={toPos(F.pmin)} onChange={e => set('pmin', Math.min(toPrice(+e.target.value), F.pmax))} />
          <input type="range" min="0" max="100" value={toPos(F.pmax)} onChange={e => set('pmax', Math.max(toPrice(+e.target.value), F.pmin))} />
          <div className="small muted">{money(F.pmin || 0)} – {F.pmax >= PMAX ? 'any' : money(F.pmax)} (from-price per project)</div>
          <Bool k="pOnReq" label="Include “price on request”" />
        </Pill>
        <Pill id="loc" label={F.hood.length + F.city.length ? `Location · ${F.hood.length + F.city.length}` : 'Location'} keys={['hood', 'city']} wide>
          <div className="row"><button className="fbtn done" onClick={() => setF(f => ({ ...f, city: [], hood: ['Catete', 'Laranjeiras', 'Flamengo', 'Botafogo', 'Urca', 'Copacabana', 'Arpoador', 'Ipanema', 'Leblon'] }))}>Preset: Largo do Machado → Leblon</button></div>
          <div className="two"><CheckList title="Cities" items={cities} sel={F.city} onChange={v => set('city', v)} /><CheckList title="Neighborhoods" items={hoods} sel={F.hood} onChange={v => set('hood', v)} searchable /></div>
        </Pill>
        <Pill id="home" label="Home type" keys={['kind', 'bd', 'bdMax', 'areaMin', 'levels']}>
          <select value={F.kind} onChange={e => set('kind', e.target.value)}><option value="">Any unit type</option><option value="studio">Studio</option><option value="apartment">Apartment</option><option value="garden">Garden / house</option><option value="duplex">Duplex</option><option value="penthouse">Penthouse</option><option value="commercial">Shop / office</option></select>
          <select value={F.bd} onChange={e => set('bd', e.target.value)}><option value="">Min bedrooms</option>{[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}+ bedrooms</option>)}</select>
          <select value={F.bdMax} onChange={e => set('bdMax', e.target.value)}><option value="">Max bedrooms</option>{[1, 2, 3].map(n => <option key={n} value={n}>up to {n} bedroom{n > 1 ? 's' : ''}</option>)}</select>
          <input type="number" placeholder="Min m² (largest unit)" value={F.areaMin} onChange={e => set('areaMin', e.target.value)} />
          <b className="sm">Unit level</b><div className="row"><Chk k="levels" v="garden" label="Garden / ground" /><Chk k="levels" v="apartment" label="Typical floor" /><Chk k="levels" v="penthouse" label="Penthouse / top" /></div>
        </Pill>
        <Pill id="bldg" label="Building" keys={['floorsMin', 'floorsMax']}>
          <b className="sm">Building floors</b>
          <div className="prow"><input type="number" placeholder="Min" value={F.floorsMin} onChange={e => set('floorsMin', e.target.value)} /><span>–</span><input type="number" placeholder="Max" value={F.floorsMax} onChange={e => set('floorsMax', e.target.value)} /></div>
          <div className="small muted">Floor count is stated on only ~14% of pages; others drop out when this is set.</div>
        </Pill>
        <Pill id="view" label={F.views.length ? `View · ${F.views.length}` : 'View'} keys={['views', 'viewMode']}>
          <div className="seg"><button className={F.viewMode === 'and' ? 'on' : ''} onClick={() => set('viewMode', 'and')}>Match ALL</button><button className={F.viewMode === 'or' ? 'on' : ''} onClick={() => set('viewMode', 'or')}>Match ANY</button></div>
          <Chk k="views" v="sea_view" label="Sea" /><Chk k="views" v="lagoon_view" label="Lagoon" /><Chk k="views" v="christ_view" label="Christ the Redeemer" /><Chk k="views" v="sugarloaf_view" label="Sugarloaf" /><Chk k="views" v="mountain_view" label="Mountain / forest" />
          <div className="small muted">{F.viewMode === 'or' ? 'Listings mentioning at least one selected view.' : 'Listings mentioning every selected view.'}</div>
        </Pill>
        <Pill id="walk" label="Walk & transit" keys={['walkMin', 'metroMax']}>
          <label className="small">Walkability score (How Walkable): <b>{F.walkMin ? `≥ ${F.walkMin}` : 'any'}</b></label>
          <input type="range" min="0" max="100" step="5" value={F.walkMin} onChange={e => set('walkMin', +e.target.value)} />
          <label className="small">Walk to metro: <b>{F.metroMax > 30 ? 'any' : `≤ ${F.metroMax} min`}</b></label>
          <input type="range" min="3" max="31" value={F.metroMax} onChange={e => set('metroMax', +e.target.value)} />
          <div className="small muted">Metro time is a walking-route estimate to the nearest Rio metro station.</div>
        </Pill>
        <Pill id="air" label={F.yieldMin || F.revMin ? 'Airbnb income · on' : 'Airbnb income'} keys={['yieldMin', 'revMin']}>
          <label className="small">Min gross yield (% of unit price / yr)</label><input type="number" placeholder="e.g. 6" value={F.yieldMin} onChange={e => set('yieldMin', e.target.value)} />
          <label className="small">Min est. revenue (R$ thousand / yr)</label><input type="number" placeholder="e.g. 60" value={F.revMin} onChange={e => set('revMin', e.target.value)} />
          <div className="small muted">Estimate = median 12-month revenue of actively booked (60+ nights) entire-home Airbnb listings with the same bedroom count nearest to the building (Inside Airbnb, Sep 2026), adjusted for the unit’s size. “Low confidence” = fewer than 15 comps within 1.5 km; those sort last. Gross, before fees, costs and vacancy risk; assumes the unit is operated as a short-term rental, which not every building allows.</div>
        </Pill>
        <Pill id="more" label={F.balcony || F.airbnb || F.pets || F.amen.length ? 'More · on' : 'More'} keys={['balcony', 'airbnb', 'pets', 'amen']}>
          <Bool k="balcony" label="Balcony / terrace" /><Bool k="airbnb" label="Airbnb / short-term rental possible" /><Bool k="pets" label="Dog / pet friendly" />
          <Chk k="amen" v="near_beach" label="Near the beach" /><Chk k="amen" v="pool" label="Pool" /><Chk k="amen" v="gym" label="Gym" /><Chk k="amen" v="rooftop" label="Rooftop" /><Chk k="amen" v="furnished" label="Furnished" />
          <div className="small muted">Matches what the developer’s page mentions; silent pages are excluded when on.</div>
        </Pill>
        {nOn > 0 && <button className="fbtn link" onClick={() => setF({ ...DEFAULT_F, q: F.q })}>Reset all</button>}
      </div>
    </header></PillCtx.Provider>);
}

const COMMERCIAL = /upside|offices|office|corporate|business|comercial/;

function Detail({ p, F, selUnit, onClose, onZoom }) {
  useEffect(() => { if (selUnit >= 0) setTimeout(() => document.getElementById('u' + selUnit)?.scrollIntoView({ block: 'center' }), 60); }, [selUnit, p]);
  const hit = new Set(matchedUnits(p, F)); const dim = unitFilterOn(F);
  const avail = p.units.filter(u => u.status === 'available'), sold = p.units.filter(u => u.status === 'sold');
  const photos = [p.image, ...p.gallery].filter(Boolean).filter((u, i, a) => a.indexOf(u) === i).map(u => ({ full: u, thumb: u }));
  const plansAll = p.plans.map(pl => ({ full: pl.src, thumb: pl.src }));
  return (
    <div className="detail">
      <button className="back" onClick={onClose}>← All listings</button>
      <img className="hero" src={photos[0]?.thumb} referrerPolicy="no-referrer" alt={p.name} onClick={() => onZoom(photos, 0)} />
      <h2>{p.name}</h2>
      {p.status === 'unknown' ? <p className="warn">Availability not stated on the source page</p> : <p className="badge">For sale · {unitsLeft(p)}</p>}
      {COMMERCIAL.test(p.slug) && <p className="warn">Note: commercial building (offices and shops), not residential.</p>}
      <p className="addr">{p.address}{p.city !== 'Rio de Janeiro' ? `, ${p.city}` : ', Rio de Janeiro'}{p.geo_precision === 'neighborhood' ? ' (map position approximate — neighborhood center)' : ''}</p>
      <dl>
        <dt>Price from</dt><dd>{p.from_price ? money(p.from_price) : 'On request'}</dd>
        <dt>Stage / delivery</dt><dd>{STAGE[stageOf(p.delivery)][0]}{p.delivery && stageOf(p.delivery) === 'building' ? ` · ${dateText(p)}` : ''}</dd>
        <dt>Size</dt><dd>{area(p) ?? '–'}</dd>
        <dt>Bedrooms</dt><dd>{beds(p) ?? '–'}</dd>
        <dt>Units in project</dt><dd>{p.total_units ?? '–'}</dd>
        <dt>Developer / builder</dt><dd>{p.builder ?? '–'}</dd>
        <dt>Project type</dt><dd>{works(p.works_type) ?? '–'}</dd>
      </dl>
      <Facts p={p} />
      <p className="intro">{p.intro_en}</p>

      <h3>Units & their floor plans</h3>
      {p.units.length ? <div className="ucards">{p.units.map((u, ui) => {
        const mine = p.plans.map((pl, i) => pl.units.includes(ui) ? i : -1).filter(i => i >= 0);
        return (
          <div key={ui} id={'u' + ui} className={'ucard ' + u.status + (ui === selUnit ? ' picked' : '') + (dim && !hit.has(u) ? ' nomatch' : '')}>
            <div className="uhead"><b>{unitType(u.type)}</b><span>{u.status === 'sold' ? 'SOLD' : u.price ? money(u.price) : 'Price on request'}</span></div>
            <div className="uspec">{fmt(u.area)} m² ({sqft(u.area)} sq ft){u.bedrooms != null ? ` · ${fmt(u.bedrooms)} bd` : ''}{u.suites ? ` · ${fmt(u.suites)} suite${u.suites > 1 ? 's' : ''}` : ''}{u.parking ? ` · ${fmt(u.parking)} parking` : ''}</div>
            <AffordLine p={p} u={u} F={F} />
            {u.air && <div className="uair">🏖 Est. Airbnb revenue <b>R$ {Math.round(u.air.rev / 1000)}K/yr</b> (typical range R$ {Math.round(u.air.lo / 1000)}–{Math.round(u.air.hi / 1000)}K){yieldOf(p, u) != null ? <> · gross yield <b>{yieldOf(p, u).toFixed(1)}%</b></> : null}<div className="small muted">≈ R$ {u.air.adr}/night × {u.air.occ} booked nights · based on {u.air.n} active {u.bedrooms === 0 ? 'studio' : u.bedrooms + '-bedroom'} Airbnb listings within {u.air.r >= 1000 ? u.air.r / 1000 + ' km' : u.air.r + ' m'}{p.f.short_term_banned ? ' · this building’s page mentions short-term rental restrictions' : ''}</div></div>}
            {mine.length ? <div className="uplans">{mine.map(i => <img key={i} src={p.plans[i].src} referrerPolicy="no-referrer" loading="lazy" alt="Floor plan" onClick={() => onZoom(plansAll, i)} />)}</div>
              : <div className="muted small">{p.plans.length ? 'No plan matched to this unit by size — see all project plans below.' : 'No floor plan published for this project.'}</div>}
          </div>);
      })}</div> : <p className="muted">No unit-by-unit table on the source page; see ranges above.</p>}

      <h3>All floor plans for this project ({p.plans.length})</h3>
      {p.plans.length ? <div className="grid">{p.plans.map((f, i) => <img key={f.src} src={f.src} referrerPolicy="no-referrer" loading="lazy" alt={`Floor plan ${i + 1}`} onClick={() => onZoom(plansAll, i)} />)}</div>
        : <p className="muted">The source page has no floor plans published for this project.</p>}

      <h3>Photos & renders ({photos.length})</h3>
      <div className="grid">{photos.map((f, i) => <img key={f.full + i} src={f.thumb} loading="lazy" referrerPolicy="no-referrer" alt="" onClick={() => onZoom(photos, i)} />)}</div>
      <a className="src" href={p.url} target="_blank" rel="noopener">Original listing page (Portuguese) ↗</a>
    </div>
  );
}

const FLAGS = [['sea_view', 'Sea view'], ['lagoon_view', 'Lagoon view'], ['christ_view', 'Christ the Redeemer view'], ['sugarloaf_view', 'Sugarloaf view'], ['mountain_view', 'Mountain / forest view'], ['near_beach', 'Near the beach'], ['balcony', 'Balcony / terrace'], ['pool', 'Pool'], ['gym', 'Gym'], ['rooftop', 'Rooftop / solarium'], ['furnished', 'Furnished / decorated'], ['short_term_rental', 'Airbnb / short-term rental mentioned'], ['pets', 'Pet amenities mentioned']];
function Facts({ p }) {
  const on = FLAGS.filter(([k]) => p.f[k]);
  return (
    <div className="facts">
      <div className="chips">{on.length ? on.map(([k, l]) => <span key={k} title={p.evidence?.[k] ? '“…' + p.evidence[k] + '…” (Portuguese source text)' : ''}>{l}</span>) : <span className="muted">No view/amenity keywords found on the source page</span>}</div>
      <p className="small muted">Tags come from keywords on the developer’s page; a missing tag means “not mentioned”, not “no”. Hover a tag for the source sentence.</p>
      <p>{p.metro ? <>🚇 <b>{p.metro.min} min walk</b> ({p.metro.meters.toLocaleString('en-US')} m) to {p.metro.station} metro station{p.metro.via === 'estimate' ? ' (estimated)' : ''}{p.metro.precise ? '' : ' — approximate, pin is neighborhood-level'}</> : <span className="muted">🚇 No metro station within ~4 km</span>}</p>
      {p.walk?.score != null && <p>🚶 <b>Walkability {p.walk.score}/100</b> — {p.walk.rating}{p.geo_precision === 'neighborhood' ? ' (neighborhood-center position)' : ''} · <a href={p.walk.url} target="_blank" rel="noopener">view on How Walkable ↗</a><br /><span className="small muted">Score for this address from <a href="https://howwalkable.com" target="_blank" rel="noopener">How Walkable</a> (CC BY 4.0); pin position is geocoded from the listing’s street address.</span></p>}
      {p.building_floors && <p>🏢 {p.building_floors} floors (per page)</p>}
    </div>);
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
  const [F, setF] = useState(DEFAULT_F);
  const [selUnit, setSelUnit] = useState(-1), [sel, setSel] = useState(null), [zoom, setZoom] = useState(null);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}properties.json`).then(r => r.json()).then(setAll);
  }, []);
  const geo = useRef(null);
  useEffect(() => {
    if (map.current) return;
    const m = map.current = new mapboxgl.Map({ container: el.current, style: 'mapbox://styles/mapbox/light-v11', center: [-43.25, -22.95], zoom: 10.5 });
    m.addControl(new mapboxgl.NavigationControl());
    m.on('load', () => {
      m.addSource('p', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster: true, clusterRadius: 38, clusterMaxZoom: 14 });
      m.addLayer({ id: 'clusters', type: 'circle', source: 'p', filter: ['has', 'point_count'], paint: { 'circle-color': '#364fc7', 'circle-opacity': .85, 'circle-radius': ['step', ['get', 'point_count'], 14, 10, 18, 50, 24], 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } });
      m.addLayer({ id: 'cluster-n', type: 'symbol', source: 'p', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12 }, paint: { 'text-color': '#fff' } });
      m.addLayer({ id: 'pts', type: 'circle', source: 'p', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': ['get', 'color'], 'circle-radius': 7, 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } });
      m.addLayer({ id: 'sel', type: 'circle', source: 'p', filter: ['==', ['get', 'url'], ''], paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': 13, 'circle-stroke-width': 3, 'circle-stroke-color': '#111' } });
      m.on('click', 'clusters', e => { const f = m.queryRenderedFeatures(e.point, { layers: ['clusters'] })[0]; m.getSource('p').getClusterExpansionZoom(f.properties.cluster_id, (err, z) => !err && m.easeTo({ center: f.geometry.coordinates, zoom: z + .5 })); });
      m.on('click', 'pts', e => setSel(e.features[0].properties.url));
      const pop = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 12 });
      m.on('mouseenter', 'pts', e => { m.getCanvas().style.cursor = 'pointer'; const f = e.features[0]; pop.setLngLat(f.geometry.coordinates).setHTML(`<b>${f.properties.name}</b><br>${f.properties.neighborhood}<br>${f.properties.line}`).addTo(m); });
      m.on('mouseleave', 'pts', () => { m.getCanvas().style.cursor = ''; pop.remove(); });
      m.on('mouseenter', 'clusters', () => m.getCanvas().style.cursor = 'pointer'); m.on('mouseleave', 'clusters', () => m.getCanvas().style.cursor = '');
      m.on('moveend', () => { if (Date.now() < skipUntil.current) return; const b = m.getBounds(); setBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); });
      m.resize(); geo.current = true; setMapReady(true);
    });
  }, []);
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => {
    const k = e => { if (!zoom) return; if (e.key === 'Escape') setZoom(null); if (e.key === 'ArrowRight') setZoom(z => ({ ...z, i: (z.i + 1) % z.list.length })); if (e.key === 'ArrowLeft') setZoom(z => ({ ...z, i: (z.i - 1 + z.list.length) % z.list.length })); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [zoom]);

  const count = key => { const m = {}; all.forEach(p => { if (p[key]) m[p[key]] = (m[p[key]] ?? 0) + 1; }); return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])); };
  const hoods = useMemo(() => count('neighborhood'), [all]);
  const cities = useMemo(() => count('city'), [all]);
  const [sort, setSort] = useState('rel');
  const [leftW, setLeftW] = useState(() => +localStorage.getItem('leftW') || Math.round(window.innerWidth * 0.54));
  const dragging = useRef(false);
  useEffect(() => {
    const move = e => { if (!dragging.current) return; const x = (e.touches ? e.touches[0].clientX : e.clientX); setLeftW(Math.min(Math.max(x, 320), window.innerWidth - 280)); };
    const up = () => { if (!dragging.current) return; dragging.current = false; document.body.classList.remove('resizing'); };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up); window.addEventListener('touchmove', move); window.addEventListener('touchend', up);
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); window.removeEventListener('touchmove', move); window.removeEventListener('touchend', up); };
  }, []);
  useEffect(() => { localStorage.setItem('leftW', leftW); map.current?.resize(); }, [leftW]);
  const [bounds, setBounds] = useState(null);
  const [follow, setFollow] = useState(true);
  const skipUntil = useRef(0);
  const filtered = useMemo(() => all.filter(p => p.coords && matches(p, F)), [all, F]);
  const entries = useMemo(() => filtered.flatMap(p => { const us = matchUnits(p, F) ?? []; return us.length ? us.map(u => ({ p, u, ui: p.units.indexOf(u) })) : [{ p, u: null, ui: -1 }]; }), [filtered, F]);
  const shown = useMemo(() => {
    const l = follow && bounds ? entries.filter(({ p }) => p.coords[0] >= bounds[0] && p.coords[0] <= bounds[2] && p.coords[1] >= bounds[1] && p.coords[1] <= bounds[3]) : entries;
    const pr = e => e.u ? e.u.price : e.p.from_price, ar = e => e.u ? e.u.area : e.p.area_max;
    const key = { price_asc: e => pr(e) ?? 1e12, price_desc: e => -(pr(e) ?? 0), walk: e => -(e.p.walk?.score ?? -1), metro: e => e.p.metro?.min ?? 999, size: e => -(ar(e) ?? 0), yield: e => -(yieldOf(e.p, e.u) ?? -1) + (airOf(e.p, e.u)?.conf ? 0 : 1000), rev: e => -(airOf(e.p, e.u)?.rev ?? -1) + (airOf(e.p, e.u)?.conf ? 0 : 1e9) }[sort];
    return key ? [...l].sort((a, b) => key(a) - key(b)) : l;
  }, [entries, bounds, follow, sort]);
  const listRef = useRef(null);
  useEffect(() => { listRef.current?.scrollTo({ top: 0 }); }, [bounds]);

  useEffect(() => {
    if (!mapReady) return;
    const m = map.current;
    m.getSource('p').setData({ type: 'FeatureCollection', features: filtered.map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p.coords },
      properties: { url: p.url, name: p.name, neighborhood: p.neighborhood ?? '', color: STAGE[stageOf(p.delivery)][1], line: [beds(p), priceOf(p, F) ? 'from ' + money(priceOf(p, F)) : 'price on request'].filter(Boolean).join(' · ') } })) });
    if (filtered.length >= all.length - 1) m.jumpTo({ center: [-43.27, -22.95], zoom: 10.2 });
    else if (filtered.length) { const b = new mapboxgl.LngLatBounds(); filtered.forEach(p => b.extend(p.coords)); m.fitBounds(b, { padding: 60, maxZoom: 14, duration: 0 }); }
  }, [filtered, mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    map.current.setFilter('sel', ['==', ['get', 'url'], sel ?? '']);
    const p = all.find(x => x.url === sel);
    if (p) { skipUntil.current = Date.now() + 2500; } if (p) map.current.flyTo({ center: p.coords, zoom: Math.max(map.current.getZoom(), 15) });
  }, [sel, mapReady]);

  const selected = all.find(p => p.url === sel);
  return (
    <div className="app">
      <Topbar F={F} setF={setF} hoods={hoods} cities={cities} />
      <div className="main">
        <section className="listpane" style={{ width: leftW }} ref={listRef}>
          {selected ? <Detail p={selected} F={F} selUnit={selUnit} onClose={() => setSel(null)} onZoom={(list, i) => setZoom({ list, i })} /> : <>
            <div className="lhead">
              <div><h1>Rio de Janeiro new developments for sale</h1><div className="sub"><b>{shown.length}</b> {follow ? `units for sale in this map area · ${entries.length} match filters · ` : `units match filters · `}{all.length} buildings · source: lancamento.invexo.com.br/rj</div><label className="chk follow"><input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} />Search as I move the map</label></div>
              <label className="sort">Sort: <select value={sort} onChange={e => setSort(e.target.value)}><option value="rel">Default</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="walk">Walk score</option><option value="metro">Nearest metro</option><option value="size">Largest unit</option><option value="yield">Airbnb gross yield</option><option value="rev">Est. Airbnb revenue</option></select></label>
            </div>
            <div className="cards">
              {shown.map(({ p, u, ui }) => {
                const plan = u ? p.plans.find(pl => pl.units.includes(ui)) : null;
                const specs = u ? `${fmt(u.area)} m² (${sqft(u.area)} sq ft)${u.bedrooms != null ? ` · ${fmt(u.bedrooms)} bd` : ''}${u.suites ? ` · ${fmt(u.suites)} ste` : ''}${u.parking ? ` · ${fmt(u.parking)} pk` : ''}` : [beds(p), area(p)?.split(' (')[0]].filter(Boolean).join(' · ') || '—';
                return (
                <article key={p.url + ':' + ui} className="card" onClick={() => { setSel(p.url); setSelUnit(ui); }}>
                  <div className="cimg"><img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span className="stg" style={{ background: STAGE[stageOf(p.delivery)][1] }}>{STAGE[stageOf(p.delivery)][0].split(' (')[0]}</span>
                    {plan && <img className="pthumb" src={plan.src} referrerPolicy="no-referrer" loading="lazy" alt="Floor plan" />}
                    {p.walk?.score != null && <span className="ws">🚶 {p.walk.score}</span>}</div>
                  <div className="cbody">
                    <div className="cprice">{(u ? u.price : p.from_price) ? money(u ? u.price : p.from_price) : 'Price on request'}</div>
                    <div className="cspec">{u ? <b>{unitType(u.type)}</b> : null}{u ? ' · ' : ''}{specs}</div>
                    <AffordLine p={p} u={u} F={F} />
                    {p.stale && <div className="cwarn" title={p.stale}>⚠ Check price/dates: {p.stale}</div>}
                    {airOf(p, u) && <div className="cair">🏖 Est. Airbnb{!airOf(p, u).conf && <span className="muted" title="Few or distant comparable listings"> (low confidence)</span>} <b>R$ {Math.round(airOf(p, u).rev / 1000)}K/yr</b>{yieldOf(p, u) != null && <> · <b>{yieldOf(p, u).toFixed(1)}%</b> gross yield</>}{p.f.short_term_banned && <span className="warn"> · rentals restricted</span>}</div>}
                    <div className="cname">{p.name}</div>
                    <div className="caddr">{p.address ?? p.neighborhood}</div>
                    <div className="cfoot">{!u ? <span className="muted">{p.status === 'unknown' ? 'Availability not stated' : 'Unit table not published'}</span> : <span className="badge">For sale</span>}{p.metro && <span>🚇 {p.metro.min} min</span>}</div>
                    <div className="cmeta">{plan ? 'Floor plan matched' : u ? 'No matched plan' : `${p.plans.length} floor plans`} · {p.gallery.length + 1} photos in building</div>
                  </div>
                </article>); })}
              {!shown.length && <p className="muted pad">No listings match these filters.</p>}
            </div>
          </>}
        </section>
        <div className="divider" role="separator" aria-orientation="vertical" title="Drag to resize · double-click to reset"
          onMouseDown={() => { dragging.current = true; document.body.classList.add('resizing'); }} onTouchStart={() => { dragging.current = true; }}
          onDoubleClick={() => setLeftW(Math.round(window.innerWidth * 0.54))}><i /></div>
        <div id="map" ref={el} />
      </div>
      {zoom && <div className="lightbox" onClick={() => setZoom(null)}>
        <img src={zoom.list[zoom.i].full} referrerPolicy="no-referrer" alt="" onClick={e => e.stopPropagation()} />
        <span className="count">{zoom.i + 1} / {zoom.list.length} · ←/→ to browse, Esc to close</span></div>}
    </div>
  );
}
