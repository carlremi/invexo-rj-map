// Portuguese -> English for the structured fields scraped from lancamento.invexo.com.br
const WORDS = [
  [/Apartamento Double Su[ií]tes?/i, 'Double-suite apartment'], [/Garden Double Su[ií]te/i, 'Garden double suite'],
  [/Double Su[ií]tes?/i, 'Double suite'], [/Apartamento UpGarden/i, 'Up-garden apartment'],
  [/Apartamento tipo/i, 'Typical apartment'], [/Apartamento linear/i, 'Linear apartment'],
  [/Apartamento Duplex/i, 'Duplex apartment'], [/Apartamento Studio/i, 'Studio apartment'],
  [/Apartamento Double/i, 'Double apartment'], [/Apartamento garden/i, 'Garden apartment'],
  [/Apartamento/i, 'Apartment'], [/Cobertura duplex/i, 'Duplex penthouse'], [/Cobertura linear/i, 'Linear penthouse'],
  [/Cobertura/i, 'Penthouse'], [/Double studio garden/i, 'Garden double studio'], [/Double studio/i, 'Double studio'],
  [/Studio up garden/i, 'Up-garden studio'], [/Studio garden/i, 'Garden studio'], [/Studio frontal/i, 'Front-facing studio'],
  [/Studio rooftop/i, 'Rooftop studio'], [/Up Studio/i, 'Up studio'], [/Studios?/i, 'Studio'],
  [/Casa Garden/i, 'Garden house'], [/Sala Comercial/i, 'Commercial office'], [/Loja/i, 'Shop'],
  [/^Duplex$/i, 'Duplex'], [/^Garden$/i, 'Garden'],
];
export const unitType = t => { for (const [re, en] of WORDS) if (re.test(t ?? '')) return en; return t ?? ''; };

const MONTHS = { janeiro: 'January', fevereiro: 'February', 'março': 'March', abril: 'April', maio: 'May', junho: 'June', julho: 'July', agosto: 'August', setembro: 'September', outubro: 'October', novembro: 'November', dezembro: 'December' };
export const delivery = d => {
  if (!d) return null;
  if (/futuro lan/i.test(d)) return 'Future launch';
  if (/lan[çc]amento/i.test(d)) return 'Launch';
  if (/breve/i.test(d)) return 'Coming soon';
  if (/pront/i.test(d)) return 'Ready to move in';
  let m = d.match(/^(\p{L}+)[\s/]+(\d{4})$/u); if (m && MONTHS[m[1].toLowerCase()]) return `${MONTHS[m[1].toLowerCase()]} ${m[2]}`;
  m = d.match(/^(\p{L}+)\s+(\d{2})$/u); if (m && MONTHS[m[1].toLowerCase()]) return `${MONTHS[m[1].toLowerCase()]} 20${m[2]}`;
  m = d.match(/^(\d{2})\/(\d{4})$/); if (m) return `${Object.values(MONTHS)[+m[1] - 1]} ${m[2]}`;
  m = d.match(/^(\d+) meses$/); if (m) return `${m[1]} months`;
  return d;
};
export const works = w => ({ 'Incorporação': 'New development (incorporation)', 'Administração': 'Cost-plus construction (administration)' }[w] ?? w);
