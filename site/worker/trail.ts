// The trail of a home (/p/{id}/trail): what each step of the system left behind on it, and where those who speak of the home cannot all be
// right. Here the second: a pure function of what is kept, by code alone. No model is asked, so opening a trail costs nothing, and a line on it
// can be checked by hand. Who may speak: an ad's form and its words, an older ad, the photos as they were read, the sums of the sun, the judges,
// and a person. What each says is kept beside who says it; what settles it is said only where something does. Drawn in pages/trail.ts.

import { dayMonth, TIER_LABEL, SOURCE_LABEL, euro } from './lib/html.ts';
import { sentencesOf, type Counted } from './lib/counted.ts';
import { wordsOf, type AdWords, type Parking } from './lib/ad-words.ts';
import { saidOf } from './lib/parking.ts';

type Json = Record<string, unknown>;
export type Region = 'flanders' | 'brussels';
/** `before`: the words it had until it was rewritten, oldest first, where they were kept. */
export interface Ad { key: string; source: string; gone: boolean; first_seen: number; data: Json; before?: Array<{ until: number; text: string }> }
/** A judge's verdict. `home`: the home it was given on, which may since have become this one. `judge`: its version; `input`: the hash of what it read; `facts`: what it read in the words of parking and a tenant. */
export interface Verdict { id: string; home: string; stage: string; tier: string; score: number; at: number; models: string; judge: string; input: string; combined?: boolean; current: boolean; why: string;
  fit: Record<string, { score?: number | null; basis?: string | null; note?: string | null }>; facts: { parking?: string; parking_price?: number | null; tenancy?: string; let_until?: string | null } | null }
/** A room as it stands. `sides`, `ad`: the ways it faces by its photos and by its ad, in words; `hours`: of direct sun a day, a number a month. */
export interface Room { name: string; kind: string; sides: string[]; ad: string[]; differs: boolean; guess: boolean; why: string; year: string | null; hours: number[] | null; evening: string | null; trees: boolean }
/** A point on which the reader of the photos (`one`) and the second reader or the ad (`other`) differed, whether the reader's own answer is sure to stand, and what the third made of it. */
export interface Point { alarm: string; one: string; other: string; stands: boolean; settled: boolean; sure: number | null; why: string }
export interface Facts { counted?: Counted | null; region: Region | null; house: boolean; ads: Ad[]; verdicts: Verdict[]; answer: { thumb: number; who: string } | null; rooms: Room[];
  photos: Array<{ n: number; of: string; real: string; room?: string | null; flag?: string | null }>; points: Point[] }

/** Who says it: each has a colour and a word of its own on the page. */
export type By = 'form' | 'words' | 'old' | 'photos' | 'map' | 'judge' | 'person';
export interface Saying { by: By; who: string; says: string; quote?: string; right?: true; earlierText?: true }
/** Where they cannot all be right. `so`: what settles it, or who can; `open`: nothing here does. */
export interface Clash { id: string; step: 'one' | 'rooms' | 'sides' | 'sun' | 'judge' | 'second' | 'you'; what: string; says: Saying[]; so: string | null; open: boolean }

// ---------------------------------------------------------------- the energy label

/** house/judge.py ENERGY_SCALES, whose words the judges read: each letter up to its number, and the last one above. */
export const SCALES: Record<Region, { name: string; bands: Array<[string, number]>; last: string }> = {
  flanders: { name: 'Flanders', bands: [['A+', 0], ['A', 100], ['B', 200], ['C', 300], ['D', 400], ['E', 500]], last: 'F' },
  brussels: { name: 'Brussels', bands: [['A', 45], ['B', 95], ['C', 150], ['D', 210], ['E', 275], ['F', 345]], last: 'G' },
};
export const letterOf = (region: Region, kwh: number): string => SCALES[region].bands.find(([, top]) => kwh <= top)?.[0] ?? SCALES[region].last;
/** Whether a label may stand for a number: an ad rounds its number, so one within 1 of a limit goes with either letter. A + or - in Brussels is a part of its letter. */
function goesWith(region: Region, label: string, kwh: number): boolean {
  const plain = (l: string) => (region === 'brussels' ? l.replace(/[+-]+$/, '') : l.replace(/^A\++$/, 'A+').replace(/^([B-F])[+-]$/, '$1'));
  return [kwh, kwh - 1, kwh + 1].some((k) => letterOf(region, k) === plain(label));
}

// ---------------------------------------------------------------- who says what

export const sourceName = (s: string): string => SOURCE_LABEL[s] ?? s.charAt(0).toUpperCase() + s.slice(1);
const list = (w: string[]): string => (w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w.at(-1)}` : w.join(''));
const unique = <T>(a: T[]): T[] => [...new Set(a)];
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const an = (letter: string) => (/^[AEF]/.test(letter) ? 'an' : 'a');

/** What the forms give for one box, those with one answer together: "Site A and Site B: 71 m²", "Older ads on Site A: 81 m²". `alone`: with "'s form", for where the words speak too. */
function forms<T>(ads: Ad[], read: (a: Ad) => T | null, say: (v: T) => string, alone: boolean): Array<Saying & { value: T }> {
  const out: Array<Saying & { value: T }> = [];
  for (const old of [false, true]) {
    const by = new Map<string, { value: T; from: string[]; many: number }>();
    for (const a of ads) {
      const v = a.gone === old ? read(a) : null;
      if (v === null) continue;
      const k = say(v), its = by.get(k) ?? { value: v, from: [], many: 0 };
      by.set(k, { ...its, from: unique([...its.from, sourceName(a.source)]), many: its.many + 1 });
    }
    for (const [k, { value, from, many }] of by) {
      if (old && out.some((s) => s.says === k)) continue;      // the old ad said what they say now
      const who = old ? `${many > 1 ? 'Older ads' : 'An older ad'} on ${list(from)}` : alone && from.length === 1 ? `${from[0]}’s form` : alone ? `The forms of ${list(from)}` : list(from);
      out.push({ by: old ? 'old' : 'form', who, says: k, value });
    }
  }
  return out;
}
const bare = <T>(s: Array<Saying & { value: T }>): Saying[] => s.map(({ value: _, ...q }) => q);
/** An ad's own earlier words speak as an old ad does (clashesOf), under the day they were rewritten. */
type Speaker = Ad & { until?: number; up?: boolean };
const wordsBy = (a: Speaker): Pick<Saying, 'by' | 'who' | 'earlierText'> => (a.until ? { by: 'old', earlierText: true, who: `${a.up ? `${sourceName(a.source)}’s words` : `An older ad on ${sourceName(a.source)},`} until ${dayMonth(a.until)}` } : a.gone ? { by: 'old', who: `An older ad on ${sourceName(a.source)}` } : { by: 'words', who: `${sourceName(a.source)}’s words` });
/** The same thing said by several ads, once, by the first that says it. */
const once = (s: Saying[]): Saying[] => s.filter((q, i) => s.findIndex((o) => o.by === q.by && o.says === q.says) === i);

// ---------------------------------------------------------------- where they differ

/** The label that words give beside a number: "label C", "PEB D-", "EPC rating G". */
const LETTER = /\b(?:label|epc|peb|rating|score|klasse|classe)\b[\s:=–-]*(?:rating|score|label|waarde)?[\s:=–-]*([A-G](?:\+|-)?)(?![\p{L}\d])/iu;
type Spoken = Array<{ ad: Speaker; w: AdWords }>;
const older = (a: Speaker): string => (a.until ? 'An earlier text' : 'An older ad');
const KM2 = (v: number) => `${v} kWh/m²`;

/** The energy use and the label: a box, the words, and the scale of its region. */
function energy(f: Facts, up: Ad[], spoken: Spoken): Clash[] {
  const kwh = (a: Ad) => num(a.data.epc_kwh), label = (a: Ad) => /^[A-G](?:\+{1,3}|-{1,2})?/.exec(text(a.data.epc_label)?.toUpperCase() ?? '')?.[0] ?? null, out: Clash[] = [];
  const boxes = forms(up, kwh, KM2, true), labels = unique(up.map(label).filter((l) => l !== null)), region = f.region;
  const words = spoken.filter((s) => !s.ad.gone).flatMap(({ ad, w }) => (w.kwh.length === 1 ? [{ ad, k: w.kwh[0]! }] : [])).filter(({ k }) => boxes.length > 0 && boxes.every((b) => Math.abs(b.value - k.n) > 1.5));
  const numbers = unique([...boxes.map((b) => b.value), ...words.map(({ k }) => k.n)]), apart = boxes.some((b) => Math.abs(b.value - boxes[0]!.value) > 1.5) || words.length > 0;
  if (apart) {
    // The words may give a letter of their own beside their number. Where both pairs hold in themselves, they are two certificates, and nothing here chooses.
    const own = words.flatMap(({ k }) => { const l = LETTER.exec(k.quote)?.[1]; return l && region && !labels.includes(l) && goesWith(region, l, k.n) ? [l] : []; });
    const fit = region && !own.length ? numbers.filter((n) => labels.some((l) => goesWith(region, l, n))) : [], right = fit.length === 1 && labels.length === 1 ? fit[0]! : null;
    const says = [...bare(boxes), ...once(words.map(({ ad, k }): Saying => ({ ...wordsBy(ad), says: KM2(k.n), quote: k.quote })))];
    out.push({ id: 'energy', step: 'one', what: 'Energy use', says: says.map((s) => (right !== null && s.says === KM2(right) ? { ...s, right: true } : s)), so: right !== null ? `Its label, ${labels[0]}, goes with ${right}.` : own.length && labels.length === 1 ? `Each has a label that fits it, ${labels[0]} and ${own[0]}: these may be two certificates. The agent can say which is the latest.` : null, open: right === null });
  }
  // The label against its own number is a second fault only where the number is not in doubt already.
  const one = !apart && boxes.length ? boxes[0]!.value : null, wrong = region && one !== null ? labels.filter((l) => !goesWith(region, l, one)) : [];
  const plain = unique(labels.map((l) => (region === 'brussels' ? l.replace(/[+-]+$/, '') : l)));
  if (wrong.length || plain.length > 1) {
    const is = region && one !== null ? letterOf(region, one) : null;
    out.push({ id: 'label', step: 'one', what: 'Energy label', says: bare(forms(up, label, (l) => l, true)).map((s) => (is && !wrong.includes(s.says) ? { ...s, right: true } : s)),
      so: is ? `${KM2(one!)} is ${an(is)} ${is} in ${SCALES[region!].name}.` : null, open: !is });
  }
  return out;
}

function bedrooms(f: Facts, ads: Ad[], spoken: Spoken): Clash[] {
  const boxes = forms(ads, (a) => num(a.data.bedrooms), String, true), most = Math.max(0, ...boxes.filter((b) => b.by === 'form').map((b) => b.value));
  const words = spoken.filter((s) => !s.ad.gone).flatMap(({ ad, w }) => { const top = [...w.bedrooms].sort((a, b) => b.n - a.n)[0]; return top && most && top.n > most ? [{ ...wordsBy(ad), says: String(top.n), quote: top.quote } as Saying] : []; });
  const point = f.points.find((p) => p.alarm === 'bedrooms'), seen = point ? /^(\d+) bedroom/.exec(point.one)?.[1] ?? null : null, photos: Saying[] = seen && most && Number(seen) !== most ? [{ by: 'photos', who: 'The photos', says: seen }] : [];
  if (boxes.length < 2 && !words.length && !photos.length) return [];
  return [{ id: 'bedrooms', step: 'one', what: 'Bedrooms', says: [...bare(boxes), ...once(words), ...photos], so: point?.settled ? point.why : null, open: !point?.settled }];
}

/** The other boxes a buyer goes by, where two ads fill them in differently. */
function boxes(f: Facts, ads: Ad[]): Clash[] {
  const up = ads.filter((a) => !a.gone), out: Clash[] = [];
  const add = (id: string, what: string, says: Array<Saying & { value: unknown }>, near: number, least = 0) => {
    const values = says.map((s) => s.value), far = values.some((v) => values.some((o) => (typeof v === 'number' && typeof o === 'number' ? Math.abs(v - o) > Math.max(least, near * Math.max(v, o)) : v !== o)));
    const now = says.filter((s) => s.by === 'form').length;
    if (far) out.push({ id, step: 'one', what, says: bare(says), so: now === 1 ? `Its ${up.length > 1 ? 'ads say' : 'ad says'} ${says[0]!.says} now.` : null, open: true });
  };
  const prices = hasOldAds(f.counted) ? ads : up;
  add('price', 'Asking price', forms(prices, (a) => num(a.data.price), (v) => euro(v), false), 0);
  add('size', 'Living area', forms(ads, (a) => num(a.data.living_m2), (v) => `${v} m²`, false), 0.03, 2);
  if (f.house) add('plot', 'Plot', forms(ads, (a) => num(a.data.plot_m2), (v) => `${v} m²`, false), 0.03, 2);
  add('floor', 'Floor', forms(ads, (a) => (typeof a.data.floor === 'number' ? a.data.floor : null), (v) => (v === 0 ? 'ground' : String(v)), false), 0);
  add('built', 'Built', forms(ads, (a) => num(a.data.build_year), String, false), 0.002);
  return out;
}

/** An ad's words. Where the run read its place for a car as in the price, extra or none (house/parking.py), that reading counts, as it does in the Parking row. */
function readWords(ad: Ad): AdWords {
  const w = wordsOf(ad.data.description), p = w.parking, said = saidOf(ad.data.parking_said);
  if (!p || !said) return w;
  const extra = p.how === 'must' || p.how === 'can';
  if (said === 'none') return { ...w, parking: { ...p, how: 'none', price: null } };
  if (said.how === 'included' && extra) return { ...w, parking: { ...p, how: 'in', price: null } };
  return said.how === 'extra' && !extra ? { ...w, parking: { ...p, how: 'can', price: said.price } } : w;
}

const HOW: Record<Parking['how'], string> = { must: 'must be bought', can: 'extra', in: 'in the price', none: 'none' };
const parkingSays = (p: Pick<Parking, 'how' | 'price'>): string => `${HOW[p.how]}${p.price ? `, ${euro(p.price)}` : ''}`;
function parking(f: Facts, up: Ad[], spoken: Spoken): Clash[] {
  const places = (a: Ad) => ['garage_box', 'parking_indoor', 'parking_outdoor'].reduce((n, k) => n + (num(a.data[k]) ?? 0), 0) || null, COUNT = ['', 'one', 'two', 'three'];
  const box = bare(forms(up, places, (n) => COUNT[n] ?? String(n), true)), its = spoken.filter((s) => s.w.parking).map((s) => ({ old: s.ad.gone, from: older(s.ad), p: s.w.parking!, says: { ...wordsBy(s.ad), says: parkingSays(s.w.parking!), quote: s.w.parking!.quote } as Saying }));
  const now = its.filter((s) => !s.old), old = its.filter((s) => s.old), apart = (p: Parking) => p.how === 'must' || p.how === 'can';
  const judge = f.verdicts.find((v) => v.current)?.facts ?? null, says = [...now.map((s) => s.says)];
  if (judge?.parking === 'extra' && !now.some((s) => apart(s.p))) says.push({ by: 'judge', who: 'The judge, from its words', says: parkingSays({ how: 'can', price: judge.parking_price ?? null }) });
  const extra = now.some((s) => apart(s.p)) || judge?.parking === 'extra', hows = unique(now.map((s) => s.p.how)), was = old.filter((s) => !now.some((q) => q.p.how === s.p.how));
  const must = now.some((s) => s.p.how === 'must'), forced = was.find((s) => s.p.how === 'must'), free = extra ? was.find((s) => s.p.how === 'in') : undefined, bound = must && was.some((s) => s.p.how === 'can'), changed = forced || free || bound;
  if (!((box.length > 0 && extra) || (hows.includes('in') && extra) || (hows.length > 1 && hows.includes('none')) || changed)) return [];
  const price = now.find((s) => s.p.price)?.p.price ?? judge?.parking_price ?? null;
  return [{ id: 'parking', step: 'one', what: 'Parking', says: once([...box, ...says, ...(changed ? was.map((s) => s.says) : [])]),
    so: forced ? `${forced.from} made it compulsory. Only the agent can say whether it still is.` : free ? `Now ${price ? `${euro(price)} more` : 'extra'}. ${free.from} had it in the price.` : bound ? `It was extra. Now it must be bought${price ? `, for ${euro(price)} more` : ''}.` : extra ? `Not in the price${price ? `: ${euro(price)} more` : ''}.` : null, open: !!forced || !extra }];
}

function tenant(spoken: Spoken): Clash[] {
  const its = spoken.filter((s) => s.w.tenant).map((s) => ({ old: s.ad.gone, from: older(s.ad), t: s.w.tenant!, says: { ...wordsBy(s.ad), says: s.w.tenant!.how === 'free' ? 'free' : `let${s.w.tenant!.until ? ` until ${s.w.tenant!.until}` : ''}`, quote: s.w.tenant!.quote } as Saying }));
  const now = its.filter((s) => !s.old), lets = now.filter((s) => s.t.how === 'let'), dated = its.find((s) => s.old && s.t.until), clash = lets.length > 0 && lets.length < now.length;
  if (clash) return [{ id: 'tenant', step: 'one', what: 'Tenant', says: once(now.map((s) => s.says)), so: null, open: true }];
  if (!dated || !lets.length || lets.some((s) => s.t.until)) return [];
  return [{ id: 'tenant', step: 'one', what: 'Tenant', says: once([...lets.map((s) => s.says), dated.says]), so: `Only ${lower(dated.from)} says until when.`, open: true }];
}

const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const month = (hours: number[] | null, m: number): number | null => hours?.[m] ?? null;
const OUT = ['terrace', 'balcony', 'garden', 'court'];
const NONE = 0.15;     // hours a day under which the site says "no sun" (lib/sun-kit.ts said)
function sun(f: Facts, spoken: Spoken): Clash[] {
  const out: Clash[] = [], sums = (r: Room): Saying => ({ by: 'map', who: `The sums, for the ${lower(r.name)}`, says: [r.year, r.evening].filter(Boolean).join('. ') });
  for (const r of f.rooms) if (r.differs && r.ad.length && r.sides.length) out.push({ id: `side:${r.name}`, step: 'sides', what: `Side of the ${lower(r.name)}`, says: [{ by: 'words', who: 'The ad', says: list(r.ad) }, { by: 'photos', who: 'The photos', says: `${r.guess ? 'perhaps ' : ''}${list(r.sides)}`, ...(r.why ? { quote: r.why } : {}) }], so: null, open: true });
  for (const where of ['outside', 'inside'] as const) {
    const dark = f.rooms.filter((r) => (where === 'outside' ? OUT.includes(r.kind) : r.kind === 'living') && r.hours), told = once(spoken.filter((s) => !s.ad.gone).flatMap(({ ad, w }) => w.sunny.filter((s) => s.where === where).map((s): Saying => ({ ...wordsBy(ad), says: where === 'outside' ? 'sunny' : 'bright', quote: s.quote }))));
    // Of several places outdoors the ad may mean the best one: it is contradicted only when none has the sun.
    if (!told.length || !dark.length || dark.some((r) => month(r.hours, 11)! >= NONE)) continue;
    out.push({ id: `sun:${where}`, step: 'sun', what: where === 'outside' ? 'Sun outdoors' : 'Light in the living room', says: [...told, ...dark.slice(0, 2).map(sums)],
      so: where === 'outside' ? 'No direct sun in December, by the sums.' : 'No direct sun in December. It may still be bright: the sums count direct sun alone.', open: false });
  }
  const v = f.verdicts.find((q) => q.current), light = v?.fit.light, note = [light?.basis === 'text' ? null : light?.note].find((t) => t && /\b(?:direct sun|sunlit|sunlight|sunny|full sun|sun in(?:to)?)\b/i.test(t) && !/\b(?:no|little|without|lacks?|never)\b[^,;.]*\bsun/i.test(t)), living = f.rooms.find((r) => r.kind === 'living' && r.hours);
  if (note && living && living.hours!.every((h) => h < NONE)) out.push({ id: 'sun:judge', step: 'sun', what: 'Sun in the living room', says: [{ by: 'judge', who: 'The judge, from a photo', says: note }, sums(living)],
    so: living.trees ? 'A tree stands before it. Our map takes a tree as solid, also in winter, so the sums may be the ones that are wrong.' : null, open: true });
  return out;
}

/** What a reader kept of its rooms, as one says it: "bedroom: 13; another bedroom: 14" is "bedroom in photo 13, another bedroom in photo 14". */
const roomWords = (t: string): string => t.split(/;\s*/).map((q) => q.replace(/^(another )?other(?=:)/, (_, more) => (more ? 'another room' : 'a room')).replace(/:\s*([\d, ]+)$/, (_, ns: string) => ` in photo${ns.includes(',') ? 's' : ''} ${list(ns.trim().split(/,\s*/))}`)).join('; ');
function photos(f: Facts, spoken: Spoken): Clash[] {
  const others = f.photos.filter((p) => p.of === 'another').length, out: Clash[] = [], told = once(spoken.filter((s) => s.w.elsewhere && !s.ad.gone).map((s): Saying => ({ ...wordsBy(s.ad), says: 'of another home', quote: s.w.elsewhere! })));
  if (others || told.length) out.push({ id: 'elsewhere', step: 'rooms', what: 'Whose photos', says: [...told, ...(f.photos.length ? [{ by: 'photos' as const, who: 'The photos', says: others ? `${others} of ${f.photos.length} are` : 'taken for its own' }] : [])],
    so: `${told.length ? 'The ad says so itself: t' : 'T'}hose photos say nothing of this home.`, open: false });
  // What a photo as it was taken shows of a room, beside photos of the same room that a computer furnished.
  for (const room of unique(f.photos.flatMap((p) => p.room ?? []))) {
    const its = f.photos.filter((p) => p.room === room && p.of !== 'another'), bad = its.filter((p) => p.flag && p.real === 'photo'), made = its.filter((p) => p.real === 'furnished');
    if (bad.length && made.length) out.push({ id: `staged:${room}`, step: 'rooms', what: `State of the ${lower(room)}`, says: [...bad.map((p): Saying => ({ by: 'photos', who: `Photo ${p.n}, as it was taken`, says: p.flag!, right: true })),
      { by: 'photos', who: `Photo${made.length > 1 ? 's' : ''} ${list(made.map((p) => String(p.n)))}`, says: 'furnished by computer' }], so: `Go by photo ${list(bad.map((p) => String(p.n)))}.`, open: false });
  }
  f.points.filter((p) => p.alarm === 'checker' && !(others && / another home\b|^another home\b/.test(`${p.one} ${p.other}`))).forEach((p, i) => {
    out.push({ id: `readers:${i + 1}`, step: 'rooms', what: 'Which room', says: [{ by: 'photos', who: 'First reader', says: roomWords(p.one), ...(p.settled && p.stands ? { right: true as const } : {}) }, { by: 'photos', who: 'Second reader', says: roomWords(p.other) }], so: p.why || null, open: !p.settled });
  });
  return out;
}

const APART = 3;     // points between two judges of one input that are more than a judge differs from itself (about 2)
const called = (v: Verdict): string => `${TIER_LABEL[v.tier] ?? v.tier}, ${v.score}`;
/** An opportunity can wait across an upgrade. A combined verdict uses the last assessment of that home on the same input. */
export function assessmentOf(verdicts: Verdict[], final: Verdict): Verdict | undefined {
  return verdicts.filter((v) => v.stage === 'assess' && v.home === final.home && v.input === final.input && v.at <= final.at
    && (final.combined ? v.tier === 'opportunity' : v.judge === final.judge)).at(-1);
}

function judges(f: Facts): Clash[] {
  const out: Clash[] = [], now = f.verdicts.find((v) => v.current), first = now?.stage === 'final' ? assessmentOf(f.verdicts, now) : undefined;
  if (now && first && (first.tier !== now.tier || Math.abs(first.score - now.score) >= APART)) out.push({ id: 'judges', step: 'second', what: 'The verdict', says: [{ by: 'judge', who: 'The first judge', says: called(first) }, { by: 'judge', who: 'The second judge', says: called(now), right: true }], so: 'The second judge has the last word.', open: false });
  if (now && f.answer && (f.answer.thumb === 1) !== (now.tier === 'opportunity')) out.push({ id: 'person', step: 'you', what: 'Worth a visit?', says: [{ by: 'judge', who: 'The judge', says: called(now) }, { by: 'person', who: f.answer.who, says: f.answer.thumb === 1 ? 'Worth a visit' : 'Not for me', right: true }], so: `${f.answer.who === 'You' ? 'Your' : `${f.answer.who}’s`} answer stands.`, open: false });
  return out;
}

/** Sentence headings in house/settle.py and the corresponding cards on this page. */
const TOPICS: Record<string, string> = {
  'energy label': 'label', 'energy use': 'energy', 'living area': 'size', 'building year': 'built',
  'several homes': 'several', flood_g: 'flood-g', flood_p: 'flood-p',
};
const FIELDS: Record<string, string> = { label: 'epc_label', energy: 'epc_kwh', size: 'living_m2', built: 'build_year', plot: 'plot_m2', state: 'condition' };

function hasOldAds(counted: Facts['counted']): boolean {
  return counted?.settled.some((s) => s.startsWith('old ads:')) ?? false;
}

/** Keep the evidence, but take the decision from the document that the judge read. */
function asJudged(cards: Clash[], counted: Counted | null | undefined): Clash[] {
  if (!counted) return cards;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const reasons = new Map<string, string[]>();
  for (const sentence of unique(sentencesOf(counted))) {
    const at = sentence.indexOf(':');
    if (at < 1) continue;
    const heading = sentence.slice(0, at), key = heading.toLowerCase(), id = TOPICS[key] ?? key;
    if (!byId.has(id)) byId.set(id, { id, what: heading.replace('_', ' '), step: 'one', says: [], so: null, open: false });
    const why = reasons.get(id) ?? [];
    const reason = sentence.slice(at + 1).trim();
    // The second price sentence repeats the asking price before giving the guide price.
    why.push(id === 'price' && why.length ? reason.replace(/^.*?in the price box\. /, '') : reason);
    reasons.set(id, why);
  }
  // A discarded number cannot be used to overturn the letter.
  if (reasons.has('energy') && !reasons.has('label') && typeof counted.home.epc_label === 'string') byId.delete('label');
  const old = hasOldAds(counted);
  for (const [id, c] of byId) {
    const value = counted.home[FIELDS[id] ?? id], why = reasons.get(id);
    const open = value && typeof value === 'object' && !Array.isArray(value);
    if (why || open) {
      // A tick from a local comparison could point to the value the judge discarded.
      const says = c.says.map(({ right, ...s }) => s);
      byId.set(id, { ...c, says, so: why?.join(' ') ?? null, open: !why });
      continue;
    }
    if (!old || !c.says.some((s) => s.by === 'old' && !s.earlierText)) continue;
    const current = c.says.filter((s) => s.by !== 'old' && (id !== 'parking' || s.by === 'words'));
    if (current.length !== 1 || (id !== 'parking' && value == null)) continue;
    if (c.open) byId.set(id, { ...c, open: false, so: `${current[0]!.says}, as the live ad says. The older ad was withdrawn.` });
  }
  return [...byId.values()];
}

/** Every place where those who speak of a home cannot all be right, in the order of the steps that find them. */
export function clashesOf(f: Facts): Clash[] {
  const live = f.ads.filter((a) => !a.gone), up = live.length ? live : f.ads, ads = live.length ? f.ads : f.ads.map((a) => ({ ...a, gone: false }));
  // Its earlier words the latest first: of a thing they said more than once, the day they last did is told.
  const spoken: Spoken = ads.flatMap((ad): Spoken => [{ ad, w: readWords(ad) }, ...[...(ad.before ?? [])].reverse().map((b) => ({ ad: { ...ad, gone: true, up: !ad.gone, until: b.until }, w: wordsOf(b.text) }))]);
  const project = f.counted?.settled.some((s) => s.startsWith('several homes:'));
  const adFacts = [...boxes(f, ads), ...bedrooms(f, ads, project ? [] : spoken), ...energy(f, up, spoken), ...parking(f, up, spoken)];
  return [...asJudged(adFacts, f.counted), ...tenant(spoken), ...photos(f, spoken), ...sun(f, spoken), ...judges(f)];
}
