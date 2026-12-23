// Where an address is, for a point of a place.
// The Worker asks the official registers, when somebody asks it to and never as they type: Flanders'
// first, which holds the Brussels addresses in Dutch too, then Brussels' own, in French, for what the first does not have.
// Each hears the street, its number and the town, and no box, no name before them and nothing of who asks; Cloudflare adds the site's domain
// (tiles.ts AGENT).
//
// Nothing here is kept or logged: the place keeps the spot, to some fifty metres, so that no km a member reads leads to the
// door. A request's own logs hold no address either, since the page posts it; tracing would (it keeps each URL asked), so
// wrangler.jsonc leaves that off (config.test.ts).
//
// Both registers guess. Flanders' answers "Korenmarkt 1000" with number 10, and Brussels' the Grand-Place of Mons with its own:
// so only the very number of the very street typed is found, in the town typed.

import { inBelgium, placesFor } from './places.ts';
import { AGENT } from '../tiles.ts';

const FLANDERS = 'https://geo.api.vlaanderen.be/geolocation/v4/Location', BRUSSELS = 'https://geoservices.irisnet.be/localization/Rest/Localize/getaddresses';
/** How long a register is waited for, and the most Flanders' says at once: that many of one street want their town. */
const PATIENCE = 5000, MOST = 5;

export interface Address { street: string; town: string; lat: number; lon: number }
export type Found = { found: Address[] } | { many: true } | { lost: true };
export interface Asked { street: string; number: string; postcode: number | null; town: string }

/** The cities as the site, and whoever types, may write them, and as each register does. */
const DUTCH: Record<string, string> = { ghent: 'Gent', gand: 'Gent', antwerp: 'Antwerpen', anvers: 'Antwerpen', bruges: 'Brugge', louvain: 'Leuven', malines: 'Mechelen', courtrai: 'Kortrijk', brussels: 'Brussel', bruxelles: 'Brussel' };
const dutch = (town: string) => DUTCH[town.toLowerCase()] ?? town, french = (town: string) => (dutch(town) === 'Brussel' ? 'Bruxelles' : town);
/** Kinds of street, written short. */
const SHORT: [RegExp, string][] = [[/^av\.?\s/iu, 'Avenue '], [/^ch(?:[eé]e|auss?)?\.?\s/iu, 'Chaussée '], [/^r\.\s?/iu, 'Rue '], [/^(?:bd|bld|bvd|blvd|boul)\.?\s/iu, 'Boulevard '], [/^pl\.?\s/iu, 'Place '],
  [/(^|\s)ste\.?[\s-]/iu, '$1Sainte-'], [/^st\.?[\s-]/iu, 'Sint-'], [/\sst\.?[\s-]/iu, ' Saint-'], [/str\.?$/iu, 'straat'], [/stwg\.?$/iu, 'steenweg'], [/ln\.$/iu, 'laan']];
/** What stands beside a number and is no part of it: a floor, a box. */
const BESIDE = [/[\s,]+\d+(?:e|de|ste|[èe]me|er|st|nd|rd|th)\s+(?:verd\p{L}*|[ée]tage|floor)\.?/iu,
  /[\s,]+(?:bus|bte|bo[iî]te|box|app?|apt|appartement|flat)\.?\s*(?:\d[\w./-]*(?:\s[a-z](?![\p{L}\d]))?|[a-z]\d*(?![\p{L}\d]))/iu, /[\s,]+b\.?\s?\d{1,3}\b/iu, /(?<=\d[a-z]?)\s+0\d{2,3}\b/iu];

/** An address as typed, in its parts, whatever their order; null for one with no street or no number. */
export function asked(typed: string): Asked | null {
  let text = typed.normalize('NFC').replace(/[\s\p{Cc}]+/gu, ' ').trim().replace(/^[^:\d]*:\s*/u, '').replace(/[\s,]+(?:belgium|belgië|belgie|belgique)$/iu, '')
    .replace(/\s+[-–]\s+(?!\d{1,3}\b)/gu, ', ').replace(/(^|[\s,])b[-\s]?(?=[1-9]\d{3}\s+['’]?\p{L})/iu, '$1');
  text = text.replace(/(^|[\s,])(?:n[°ºr]|no|num[ée]ro|nummer)\.?\s*(?=\d)/iu, '$1');
  const digit = (s: string) => /\d/.test(s);
  for (const re of BESIDE) { const left = text.replace(re, ''); if (digit(left)) text = left; }
  // Four digits before a word, or at the end, are a postcode where another number is left for the house.
  let postcode: number | null = null, town = '';
  const pc = /(?:^|[\s,])([1-9]\d{3})\s+(['’]?\p{L}[^,\d]*)/u.exec(text) ?? /[\s,]([1-9]\d{3})$/u.exec(text);
  const left = pc ? `${text.slice(0, pc.index)},${text.slice(pc.index + pc[0].length)}` : '';
  if (pc && digit(left)) [postcode, town, text] = [Number(pc[1]), (pc[2] ?? '').trim(), left];
  const parts = text.split(',').map((x) => x.trim()).filter(Boolean);
  if (!town && parts.length > 1 && !digit(parts.at(-1)!)) town = parts.pop()!;
  // The part with the number in it, and the one before a number alone: who lives there, or the street in the other language, is not asked.
  const bare = parts.findIndex((x) => /^\d+\s?(?:[a-z]|bis|ter)?$/iu.test(x)), at = bare < 0 ? parts.findIndex(digit) : Math.max(bare - 1, 0);
  const line = parts.slice(at, bare < 0 ? at + 1 : at + 2).join(' ');
  const N = '(\\d+(?:\\s?(?:bis|ter|[a-z])(?![\\p{L}\\d]))?)(?:\\s*[-/]\\s*\\w+)?';
  const first = new RegExp(`^${N}\\s+(\\p{L}[^\\d]*)$`, 'iu').exec(line) ?? /^(\d+)\s+(\p{L}.*\p{L})$/u.exec(line);
  const last = first ? null : new RegExp(`^(.*\\p{L}.*?)\\s+${N}(?:\\s+(['’]?\\p{L}[^\\d]*))?$`, 'iu').exec(line);
  if (!first && !last) return null;
  if (last?.[3] && !town) town = last[3].trim();
  return { street: SHORT.reduce((s, [re, whole]) => s.replace(re, whole), (first ? first[2]! : last![1]!).trim()), number: (first ? first[1]! : last![2]!).replace(/\s/g, ''), postcode, town };
}

const letters = (s: unknown) => String(s ?? '').normalize('NFD').toLowerCase().replace(/œ/g, 'oe').replace(/[^a-z0-9]/g, '');
/** A house number as it stands, its signs kept: 32_1 is not 321. */
const house = (s: unknown) => String(s).toLowerCase().replace(/\s/g, '');
/** Whether a street in `zip`, of `municipality`, is in the town typed: by the postcode; else by the name of the municipality or the
 *  village, for a town's main postcode is often written for all of it, and Brussels for any of its communes. */
function inTown(q: Asked, zip: string, municipality: unknown): boolean {
  if (q.postcode !== null && Number(zip) === q.postcode) return true;
  if (!q.town) return q.postcode === null;
  return [q.town, dutch(q.town), french(q.town)].some((t) => letters(t) === letters(municipality)) || placesFor(q.town).includes(zip) || (dutch(q.town) === 'Brussel' && Number(zip) < 1300);
}

/** A register's answer, or null when none came that could be read. Its fault is logged without the address. */
async function ask(send: typeof fetch, who: string, url: string, params: Record<string, string>, rows: string): Promise<Record<string, any>[] | null> {
  try {
    const res = await send(`${url}?${new URLSearchParams(params)}`, { headers: { 'user-agent': AGENT }, redirect: 'manual', signal: AbortSignal.timeout(PATIENCE) });
    const said = res.ok ? ((await res.json()) as Record<string, unknown>)[rows] : null;
    if (Array.isArray(said)) return said;
    console.error(`address: ${who} register answered ${res.status}, with nothing to read`);
  } catch (err) {
    console.error(`address: ${who} register did not answer: ${err instanceof Error ? err.name : 'no reason'}`);
  }
  return null;
}

/** Where the address typed is, by the registers: those that have its number, on its street, in its town. */
export async function lookUp(typed: string, send: typeof fetch = fetch): Promise<Found> {
  const q = asked(typed), pc = q?.postcode ?? null, out: Address[] = [];
  if (!q || (pc !== null && ((pc >= 1300 && pc < 1500) || (pc >= 4000 && pc < 8000)))) return { found: [] };   // the last are Wallonia's: in neither
  const add = (street: unknown, n: unknown, zip: unknown, town: unknown, lat: unknown, lon: unknown) => {
    if (typeof street !== 'string' || typeof n !== 'string' || typeof zip !== 'string' || typeof lat !== 'number' || typeof lon !== 'number' || !inBelgium(lat, lon)) return;
    if (letters(street) !== letters(q.street) || (house(n) !== house(q.number) && house(n.split('-')[0]) !== house(q.number)) || !inTown(q, zip, town)) return;
    const round = (x: number) => Math.round(x * 1000) / 1000, a = { street: `${street} ${n}`, town: `${zip} ${town}`, lat: round(lat), lon: round(lon) };
    // Twice in a register is one; two streets of a name in one town are both said.
    if (!out.some((x) => x.street === a.street && x.town === a.town && Math.abs(x.lat - a.lat) < 0.003 && Math.abs(x.lon - a.lon) < 0.004)) out.push(a);
  };
  let lost = false;
  // Flanders' takes a postcode at its word, and knows a village by it but not always by its name.
  const tries = pc !== null ? [String(pc), dutch(q.town)] : [dutch(q.town), dutch(q.town) === 'Brussel' ? '' : placesFor(q.town)[0] ?? ''];
  for (const where of tries.filter((x, i) => (i === 0 || x) && tries.indexOf(x) === i)) {
    if (out.length || lost) break;
    const rows = await ask(send, 'Flanders’', FLANDERS, { q: `${q.street} ${q.number}${where && `, ${where}`}`, c: String(MOST) }, 'LocationResult');
    for (const r of rows ?? []) add(r?.Thoroughfarename, r?.Housenumber, r?.Zipcode, r?.Municipality, r?.Location?.Lat_WGS84, r?.Location?.Lon_WGS84);
    lost = rows === null;
  }
  if (!out.length && (pc === null || pc < 1300)) {
    const where = [pc, french(q.town)].filter(Boolean).join(' ');
    const rows = await ask(send, 'Brussels’', BRUSSELS, { language: 'fr', address: `${q.street} ${q.number}${where && `, ${where}`}`, spatialReference: '4326' }, 'result');
    for (const r of rows ?? []) if (r?.qualificationText?.policeNumber === 'Found') add(r.address?.street?.name, r.address?.number, r.address?.street?.postCode, r.address?.street?.municipality, r.point?.y, r.point?.x);
    lost ||= rows === null;
  }
  const exact = out.filter((a) => a.town.startsWith(`${pc} `));
  if (exact.length) return { found: exact };
  return out.length >= MOST ? { many: true } : !out.length && lost ? { lost: true } : { found: out };
}
