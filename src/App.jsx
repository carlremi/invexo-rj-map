import React, { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN;

const popupHtml = (l) => `<div class="pop">${l.image ? `<img src="${l.image}" alt=""/>` : ''}
  <h4>${l.name}</h4><p>${l.neighborhood} · ${l.builder ?? ''}</p><p>${l.specs.join(' · ')}</p><p>${l.price ?? ''}</p>
  <a href="${l.url}" target="_blank" rel="noopener">Ver lançamento ↗</a></div>`;

export default function App() {
  const el = useRef(null), map = useRef(null), markers = useRef(new Map());
  const [all, setAll] = useState([]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);

  useEffect(() => { fetch('/listings.json').then(r => r.json()).then(setAll); }, []);

  useEffect(() => {
    if (map.current) return;
    map.current = new mapboxgl.Map({ container: el.current, style: 'mapbox://styles/mapbox/light-v11', center: [-43.25, -22.95], zoom: 10.5 });
    map.current.addControl(new mapboxgl.NavigationControl());
  }, []);

  const shown = all.filter(l => l.coords && `${l.name} ${l.neighborhood} ${l.builder}`.toLowerCase().includes(q.toLowerCase()));

  useEffect(() => {
    markers.current.forEach(m => m.remove()); markers.current.clear();
    shown.forEach(l => {
      const pin = document.createElement('div'); pin.className = 'pin';
      pin.addEventListener('click', () => setSel(l.url));
      const m = new mapboxgl.Marker({ element: pin }).setLngLat(l.coords)
        .setPopup(new mapboxgl.Popup({ offset: 14 }).setHTML(popupHtml(l))).addTo(map.current);
      markers.current.set(l.url, m);
    });
  }, [all, q]);

  useEffect(() => {
    markers.current.forEach((m, url) => m.getElement().classList.toggle('on', url === sel));
    const l = all.find(x => x.url === sel), m = markers.current.get(sel);
    if (l && m) { map.current.flyTo({ center: l.coords, zoom: Math.max(map.current.getZoom(), 13) }); if (!m.getPopup().isOpen()) m.togglePopup(); }
  }, [sel]);

  return (
    <div className="app">
      <aside className="side">
        <h1>Lançamentos RJ</h1>
        <div className="sub">{shown.length} lançamentos · posição = centro do bairro (aprox.) · fonte: lancamento.invexo.com.br/rj</div>
        <input placeholder="Buscar nome, bairro, construtora…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="list">
          {shown.map(l => (
            <div key={l.url} className={'item' + (l.url === sel ? ' on' : '')} onClick={() => setSel(l.url)}>
              <img src={l.image} alt="" loading="lazy" />
              <div><b>{l.name}</b><small>{l.neighborhood} · {l.builder}</small><small>{l.specs.join(' · ')}</small></div>
            </div>
          ))}
        </div>
      </aside>
      <div id="map" ref={el} />
    </div>
  );
}
