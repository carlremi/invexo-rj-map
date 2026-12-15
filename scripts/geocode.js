// Step 2 (geocoding, same Mapbox endpoint as chump-hunt/ingest.js):
// geocode each unique "neighborhood, city" once, then write public/listings.json
import fs from 'fs';
const env = fs.readFileSync('.env.local', 'utf8');
const token = env.match(/VITE_MAPBOX_TOKEN=(.*)/)[1].trim();
const listings = JSON.parse(fs.readFileSync('data/listings.json', 'utf8'));
const cache = {};
// Mapbox picked the wrong place for these ambiguous neighborhood names; hand-checked centers
const OVERRIDES = {
  'Arpoador': [-43.1915, -22.9890],
  'Barra Olímpica': [-43.3900, -22.9780],
  'Freguesia': [-43.3420, -22.9360],
};
for (const l of listings) {
  const q = `${l.neighborhood}, ${l.city}, RJ, Brasil`;
  if (!(q in cache)) {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${token}&limit=1&country=br&proximity=-43.2,-22.95&language=pt`;
    const d = await (await fetch(url)).json();
    cache[q] = OVERRIDES[l.neighborhood] ?? d.features?.[0]?.center ?? null;
    console.log(q, '->', cache[q]);
  }
  l.query = q;
  l.coords = cache[q];
}
// Deterministic spread so listings in the same neighborhood don't stack on one pin
const seen = {};
for (const l of listings) {
  if (!l.coords) continue;
  const n = (seen[l.query] = (seen[l.query] ?? -1) + 1);
  if (n > 0) {
    const a = n * 2.4, r = 0.0015 * Math.sqrt(n);
    l.coords = [l.coords[0] + r * Math.cos(a), l.coords[1] + r * Math.sin(a)];
  }
}
fs.writeFileSync('public/listings.json', JSON.stringify(listings, null, 1));
console.log(`geocoded ${listings.filter(l => l.coords).length}/${listings.length}`);
