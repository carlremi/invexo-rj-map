// Step 2 (geocoding, Mapbox like chump-hunt/ingest.js): geocode each property's street address.
// Sanity check: result must be inside Rio city bounds and within 6 km of its neighborhood center,
// otherwise fall back to the neighborhood center and mark precision = 'neighborhood'.
import fs from 'fs';
const token = fs.readFileSync('.env.local', 'utf8').match(/VITE_MAPBOX_TOKEN=(.*)/)[1].trim();
const props = JSON.parse(fs.readFileSync('data/properties.json', 'utf8'));
const BBOX = [-43.80, -23.10, -43.08, -22.74];
const OVERRIDES = { 'Arpoador': [-43.1915, -22.9890], 'Barra Olímpica': [-43.3900, -22.9780], 'Freguesia': [-43.3420, -22.9360] };
const km = (a, b) => Math.hypot((a[0] - b[0]) * 102, (a[1] - b[1]) * 111);
const call = async q => {
  const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${token}&limit=1&country=br&bbox=${BBOX}&proximity=-43.2,-22.95&language=pt`;
  return (await (await fetch(url)).json()).features?.[0] ?? null;
};
const nb = {};
for (const p of props) {
  const key = p.neighborhood;
  if (!nb[key]) nb[key] = OVERRIDES[key] ?? (await call(`${key}, Rio de Janeiro, RJ`))?.center;
}
for (const p of props) {
  const street = (p.address || '').replace(/\s*-\s*.*$/, '').replace(/,\s*(Rio de Janeiro|RJ)\b.*/i, '');
  const q = `${street}, ${p.neighborhood}, Rio de Janeiro, RJ`;
  const f = await call(q);
  const center = nb[p.neighborhood];
  const hasStreet = street.trim().toLowerCase() !== p.neighborhood.toLowerCase();
  const ok = hasStreet && f && f.center[0] > BBOX[0] && f.center[0] < BBOX[2] && f.center[1] > BBOX[1] && f.center[1] < BBOX[3] && (!center || km(f.center, center) < 6);
  if (ok) { p.coords = f.center; p.geo_precision = /\d/.test(street) && f.place_type[0] === 'address' ? 'address' : 'street'; }
  else { p.coords = center; p.geo_precision = 'neighborhood'; }
  p.geo_query = q;
  console.log(p.geo_precision.padEnd(13), p.slug.padEnd(34), q, ok ? '' : `(rejected: ${f?.place_name ?? 'no result'})`);
}
// small spread only for pins that fell back to the same neighborhood center
const seen = {};
for (const p of props) if (p.geo_precision === 'neighborhood') {
  const n = (seen[p.neighborhood] = (seen[p.neighborhood] ?? -1) + 1);
  if (n) { const a = n * 2.4, r = 0.0015 * Math.sqrt(n); p.coords = [p.coords[0] + r * Math.cos(a), p.coords[1] + r * Math.sin(a)]; }
}
fs.writeFileSync('public/properties.json', JSON.stringify(props, null, 1));
const c = {}; props.forEach(p => c[p.geo_precision] = (c[p.geo_precision] ?? 0) + 1); console.log(c);
