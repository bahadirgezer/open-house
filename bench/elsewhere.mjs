// A home outside Flanders and Brussels (house/elsewhere.py) in the site's own pages, for own-site.mjs. The site knows those two alone: its towns, its maps, its euros and the scale it draws a label on.
// Here what it would say of such a home goes from its pages, and what the ads and the judge's own input say stands there: its money, its country, its label as the ad gives it, how far it is from the places.

import { IDENTITY } from '../site/worker/lib/address.ts';
import { esc } from '../site/worker/lib/html.ts';

/** What `euro` of the site writes before a price while a home in another money is shown, until `money` puts that home's own there: a sign that no ad and no judge writes. */
export const MARK = '\uE000';
const SIGN = { GBP: '£', USD: '$' }, NUMBER_FIRST = ['AU', 'CA', 'FR', 'GB', 'IE', 'IN', 'LU', 'MC', 'NZ', 'US', 'ZA'];
export const money = (text, currency) => text.replace(/\uE000(\d{1,3}(?:\.\d{3})*)/g, (_, n) => (currency === 'EUR' ? `€ ${n}` : `${SIGN[currency] ?? `${currency} `}${n.replaceAll('.', ',')}`));

/** Its row as the site's database takes it: the country beside the postcode, for four digits would be a Belgian town; an address as it is written there; and no point, for there is no map to draw one on. */
export function rowOf(p, { country, name }) {
  const all = (...some) => some.filter(Boolean).join(', ') || null, first = p.number && p.street && NUMBER_FIRST.includes(country);
  return { ...p, lat: null, lon: null, box: null, street: first ? all(`${p.number} ${p.street}`, p.box) : p.street, number: first ? null : all(p.number, p.box), postcode: country === 'BE' ? p.postcode : all(p.postcode, name),
    // Worked out already, or the site does it again by the rules of Belgian addresses: then "3.º Dto" is no longer what the ad says.
    address_key: p.street ? `${p.id}:address` : null, identity_version: IDENTITY };
}

const NO_MAPS = 'The program has no maps of where this home is.';
/** What the site says instead, by what it knows of a home: why no room has a side, and why no hours are counted (pages/which-building.ts). */
const WHY = new RegExp([/(?:Which way its rooms face is n|N)ot worked out yet\. (?:It comes by itself(?:, within a day)?|Try it again once the maps answer)\./, /Its ad gives no full address, so nobody can say which way its rooms face\. The agent can tell you\./,
  /No hours of sun: the ad gives no (?:house number|street), so its building is not known\./, /(?:No hours of sun: the official maps they are worked out from|Nobody can say which way its rooms face: the official maps) are of Flanders and Brussels only\./].map((r) => r.source).join('|'), 'g');
/** What the site's page of how a home was worked out says of ads whose words its code can read, and what is so of these. */
const UNREAD = [['Everybody who speaks of this home says the same.', 'What the ads fill in does not clash. What their words say was left to the judge.'],
  ['Where ads differ, the judge gets the value that counts and why. Only unresolved facts are listed by source.', 'Where ads differ, the judge is given what each of them says.'], ['The rooms, and the map with their walls</a>', 'The rooms</a>']];
/** How far it is from each place, as its judge was told: a row a place, in the site's own form. */
function far({ input, look }) {
  if (!input) return '<p class="soft">They come with the judge’s answer.</p>';
  const its = JSON.parse(input).around?.places ?? [], limit = new Map(JSON.parse(look.hunt.places).map((p) => [p.name, p.limitKm])), dot = look.there.currency !== 'EUR';
  const km = (n) => `${dot ? n : String(n).replace('.', ',')} km`;
  const row = (p, i) => { const most = limit.get(p.name), is = most ? `${p.km > most ? 'farther than its' : 'within its'} ${km(most)}${p.km > most ? ' limit' : ''}` : 'no limit';
    return `<li${most && p.km > most ? ' class="far"' : ''}><span class="no">${i + 1}</span><span class="nm">${esc(p.name)}</span><span class="k">${km(p.km)}</span><span class="lw">${esc([p.nearest, is].filter(Boolean).join(', '))}</span></li>`; };
  const known = its.filter((p) => p.km !== null);
  return known.length ? `<ol role="list">${known.map(row).join('')}</ol><p class="cap">By road it is farther.</p>` : `<p class="soft">${its.length ? 'Its exact place is not known, so no distances.' : 'No places, so no distances.'}</p>`;
}

/** One of its pages, without what only Flanders and Brussels have. */
export function pageOf(html, r) {
  const ads = r.look.listings.map((l) => ({ ...JSON.parse(l.data), gone: l.gone })), of = (k) => (ads.find((d) => !d.gone && d[k] != null) ?? ads.find((d) => d[k] != null))?.[k];
  const label = of('epc_label'), use = of('epc_kwh'), energy = [label, use && `${use} kWh/m²`].filter(Boolean).join(', '), feet = (k) => (of(k) ? ` (${String(of(k)).replace(/\B(?=(\d{3})+$)/, ',')} sq ft)` : '');
  return html.replace(/<h1 lang="nl">/, '<h1>')
    .replace(/(<section class="hf"[^>]*><h2[^>]*>[^<]*<\/h2>)[^]*?<\/section>/, (_, head) => `${head}${far(r)}</section>`)
    .replace(/<div class="inst wf" id="place">[^]*?<div class="none">[^<]*<\/div><\/div>/, '')
    .replace(/<div class="inst"><p class="l"><span>Energy<\/span>[^]*?<\/svg><\/div>/, energy ? () => `<div class="inst"><p class="l"><span>Energy</span><b>${esc(energy)}</b></p></div>` : '')
    .replace(/(<span class="sub">[^<]*, EPC )[A-G]\+*(?=<)/, (_, head) => head + esc(label))
    .replace(/(<dt>Living area<\/dt><dd>[^<]+)/, (t) => t + feet('living_ft2')).replace(/(<dt>Plot<\/dt><dd>[^<]+)/, (t) => t + feet('plot_ft2'))
    .replace(WHY, NO_MAPS).replace(/[^]*/, (all) => UNREAD.reduce((t, [is, says]) => t.replaceAll(is, says), all));
}
