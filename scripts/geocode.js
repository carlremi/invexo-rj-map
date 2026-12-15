// Step 2 (geocoding, Mapbox like chump-hunt/ingest.js): geocode each property's street address.
// Sanity: result must be inside the RJ-state box and (for Rio city) within 6 km of its neighborhood center;
// otherwise fall back to the neighborhood center (precision = 'neighborhood').
import fs from 'fs';
const token = fs.readFileSync('.env.local', 'utf8').match(/VITE_MAPBOX_TOKEN=(.*)/)[1].trim();
const props = JSON.parse(fs.readFileSync('data/properties.json', 'utf8'));
const BBOX = [-44.7, -23.3, -41.6, -21.9];
const OTHER_CITIES = { 'Niterói': 'Niterói', 'Armação dos Búzios': 'Armação dos Búzios', 'Teresópolis': 'Teresópolis', 'Angra dos Reis': 'Angra dos Reis', 'Mangaratiba': 'Mangaratiba' };
const FIX = { 'Meier': 'Méier', 'Recreio': 'Recreio dos Bandeirantes', 'Recreio do Bandeirantes': 'Recreio dos Bandeirantes', '835 Jacarepaguá': 'Jacarepaguá', 'Boulevard Olímpico': 'Porto Maravilha' };
const OVERRIDES = { 'Arpoador': [-43.1915, -22.989], 'Barra Olímpica': [-43.39, -22.978], 'Freguesia': [-43.342, -22.936] };
const km = (a, b) => Math.hypot((a[0] - b[0]) * 102, (a[1] - b[1]) * 111);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const call = async (q, prox = '-43.2,-22.95') => {
  for (let k = 0; k < 4; k++) {
    try {
      const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${token}&limit=1&country=br&bbox=${BBOX}&proximity=${prox}&language=pt`;
      return (await (await fetch(url)).json()).features?.[0] ?? null;
    } catch { await sleep(500 * (k + 1)); }
  }
  return null;
};
const cache = new Map();
const cached = async q => { if (!cache.has(q)) cache.set(q, await call(q)); return cache.get(q); };
const nb = {};
for (const p of props) {
  p.neighborhood = FIX[p.neighborhood] ?? p.neighborhood;
  p.city = OTHER_CITIES[p.neighborhood] ?? 'Rio de Janeiro';
  if (p.city !== 'Rio de Janeiro') { p.city_listing = true; }
  const key = p.neighborhood ?? '';
  if (key && !(key in nb)) nb[key] = OVERRIDES[key] ?? (await cached(`${key}, ${p.city}, RJ`))?.center ?? null;
}
let i = 0;
for (const p of props) {
  const street = (p.address || '').replace(/\s*-\s*.*$/, '').replace(/,\s*(Rio de Janeiro|RJ)\b.*/i, '').replace(new RegExp(',\\s*' + (p.neighborhood ?? '@@') + '\\s*$', 'i'), '');
  const hasStreet = street.trim() && street.trim().toLowerCase() !== (p.neighborhood ?? '').toLowerCase();
  const q = `${street}, ${p.neighborhood ?? ''}, ${p.city}, RJ`;
  const f = hasStreet ? await cached(q) : null;
  const center = nb[p.neighborhood ?? ''];
  const inBox = f && f.center[0] > BBOX[0] && f.center[0] < BBOX[2] && f.center[1] > BBOX[1] && f.center[1] < BBOX[3];
  const near = !center || p.city !== 'Rio de Janeiro' ? true : km(f?.center ?? center, center) < 6;
  if (inBox && near) { p.coords = f.center; p.geo_precision = /\d/.test(street) && f.place_type[0] === 'address' ? 'address' : 'street'; }
  else if (center) { p.coords = center; p.geo_precision = 'neighborhood'; }
  else { p.coords = null; p.geo_precision = 'none'; }
  p.geo_query = q;
  if (++i % 100 === 0) console.log(i, '/', props.length);
  await sleep(40);
}
const seen = {};
for (const p of props) if (p.geo_precision === 'neighborhood') {
  const n = (seen[p.neighborhood] = (seen[p.neighborhood] ?? -1) + 1);
  if (n) { const a = n * 2.4, r = 0.0015 * Math.sqrt(n); p.coords = [p.coords[0] + r * Math.cos(a), p.coords[1] + r * Math.sin(a)]; }
}
fs.writeFileSync('data/properties_geo.json', JSON.stringify(props));
const c = {}; props.forEach(p => c[p.geo_precision] = (c[p.geo_precision] ?? 0) + 1); console.log(c);
console.log('no coords:', props.filter(p => !p.coords).map(p => p.slug));
