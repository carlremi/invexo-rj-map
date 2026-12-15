// Step 3: walking distance to the nearest Rio metro station (Mapbox geocoding for stations + Mapbox walking Directions).
import fs from 'fs';
const token = fs.readFileSync('.env.local', 'utf8').match(/VITE_MAPBOX_TOKEN=(.*)/)[1].trim();
const props = JSON.parse(fs.readFileSync('data/properties_geo.json', 'utf8'));
const STATIONS = ['Uruguai', 'Saens Peña', 'São Francisco Xavier', 'Afonso Pena', 'Estácio', 'Praça Onze', 'Cidade Nova', 'Central', 'Presidente Vargas', 'Uruguaiana', 'Carioca', 'Cinelândia', 'Glória', 'Catete', 'Largo do Machado', 'Flamengo', 'Botafogo', 'Cardeal Arcoverde', 'Siqueira Campos', 'Cantagalo', 'General Osório', 'Nossa Senhora da Paz', 'Jardim de Alah', 'Antero de Quental', 'Pavuna', 'Engenheiro Rubens Paiva', 'Acari/Fazenda Botafogo', 'Coelho Neto', 'Colégio', 'Irajá', 'Vicente de Carvalho', 'Thomaz Coelho', 'Engenho da Rainha', 'Inhaúma', 'Nova América/Del Castilho', 'Maria da Graça', 'Triagem', 'Maracanã', 'São Cristóvão', 'Gávea', 'São Conrado', 'Jardim Oceânico'];
const BOX = [-43.45, -23.05, -43.15, -22.80];
const km = (a, b) => Math.hypot((a[0] - b[0]) * 102, (a[1] - b[1]) * 111);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let st = fs.existsSync('data/metro_stations.json') ? JSON.parse(fs.readFileSync('data/metro_stations.json')) : null;
if (!st) {
  st = [];
  for (const n of STATIONS) {
    const q = `Estação ${n} Metrô Rio de Janeiro`;
    const r = await (await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${token}&limit=1&country=br&bbox=${BOX}&types=poi,address&proximity=-43.2,-22.93`)).json();
    const f = r.features?.[0]; console.log(n.padEnd(28), f ? `${f.place_name.slice(0, 70)} [${f.center}]` : 'NOT FOUND');
    if (f) st.push({ name: n, coords: f.center, matched: f.place_name }); await sleep(60);
  }
  fs.writeFileSync('data/metro_stations.json', JSON.stringify(st, null, 1));
}
const out = {};
let n = 0;
for (const p of props) {
  if (!p.coords || p.city !== 'Rio de Janeiro') continue;
  const near = st.map(s => ({ s, d: km(p.coords, s.coords) })).sort((a, b) => a.d - b.d).slice(0, 2);
  let best = null;
  if (near[0].d < 4) {
    for (const { s, d } of near) {
      try {
        const r = await (await fetch(`https://api.mapbox.com/directions/v5/mapbox/walking/${p.coords.join(',')};${s.coords.join(',')}?access_token=${token}&overview=false`)).json();
        const rt = r.routes?.[0]; if (rt && (!best || rt.duration < best.sec)) best = { station: s.name, meters: Math.round(rt.distance), sec: rt.duration, via: 'route' };
      } catch {}
      await sleep(30);
    }
    if (!best) best = { station: near[0].s.name, meters: Math.round(near[0].d * 1000 * 1.3), sec: near[0].d * 1.3 * 12 * 60, via: 'estimate' };
  }
  out[p.slug] = best ? { station: best.station, meters: best.meters, min: Math.round(best.sec / 60), via: best.via, precise: p.geo_precision !== 'neighborhood' } : null;
  if (++n % 100 === 0) console.log(n);
}
fs.writeFileSync('data/metro.json', JSON.stringify(out));
const mins = Object.values(out).filter(Boolean).map(x => x.min).sort((a, b) => a - b);
console.log('with station <4km:', mins.length, 'of', Object.keys(out).length, '| median min', mins[mins.length >> 1], '| <=10min', mins.filter(m => m <= 10).length);
