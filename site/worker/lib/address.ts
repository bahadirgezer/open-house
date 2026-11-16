// One home, one row. An address reaches the site as a portal wrote it: one says street
// "Modelstraat", number "84", box "0306"; another says street "Modelstraat 84",
// number "0306". `addressParts` makes both the same three parts, and `addressKey` makes of them
// one string that is equal exactly when the address is. The database refuses a second home
// under that key.
//
// This is house/identity.py in TypeScript, rule for rule; schema/address-cases.json holds the
// cases both must pass. IDENTITY names these rules: a change that could make two homes one, or
// one home two, raises it, in both files at once.

export const IDENTITY = 4;

// Python's \d, \w and \b know every alphabet, so these are spelled out and the patterns are /u.
const DIGIT = String.raw`\p{Nd}`;
const END = String.raw`(?![\p{L}\p{N}_])`;   // \b after a letter
const BOX_WORDS = 'bus|bte|bt|boite|boîte|box|appartement|appart|appt|app|apt|bp';
const BOX_WORD = `(?:${BOX_WORDS}|b)${END}`;
const LONG_WORD = `(?:${BOX_WORDS})`;   // one that is a word by itself: a "B" alone is a letter
const HOUSE_NO = String.raw`${DIGIT}+(?:\s?[A-Za-z])?(?:\s?-\s?${DIGIT}+(?:\s?[A-Za-z])?)*`;   // 62, 12A, 12 a, 47-49, 4-6-8
const LETTERED = String.raw`[A-Za-z]{1,3}[.\-]?${DIGIT}[\p{L}\p{N}_.\/\-]*`;   // a box that tells itself from a number: A1.1, b14, Z.35, V5-U16-K6
const BOX_AFTER = String.raw`\s*(?:[\-,\/]\s*)?${BOX_WORD}\.?\s*(?<box>\S.*)|\s*\/\s*(?<slash>\S.*)|\s+(?<lettered>${LETTERED}|rez|rdc)|\s*-\s*(?<letter>[A-Za-z])`;
const BOX_PREFIX = new RegExp(String.raw`^(?:${BOX_WORD}|${LONG_WORD}(?=${DIGIT}))\.?\s*`, 'iu');   // "bus 0306", and "bte1" in one word
const NUMBER_SAID = new RegExp(String.raw`^(?:nr|no|n°|nummer|num[ée]ro)\.?\s*(?=${DIGIT})`, 'iu');   // "nr. 12"
const NAME_SAID = /,?\s+(?:nr\.?|no\.|n°)$/iu;   // "Modelstraat nr." before its 14
const WHOLE_NUMBER = new RegExp(`^${HOUSE_NO}$`, 'iu');
const NUMBER_WITH_BOX = new RegExp(String.raw`^(?<number>${HOUSE_NO})(?:${BOX_AFTER}|\s+-\s+(?<dash>\S.*))$`, 'iu');   // "317 bus 0202", "160/0202", "46 b15", "433 - 6ème"
const STREET_WITH_NUMBER = new RegExp(String.raw`^(?<name>.*?[^${DIGIT}\s])\s+(?<number>${HOUSE_NO})(?:${BOX_AFTER}|(?<word>\s*(?:[\-,\/]\s*)?${LONG_WORD}${END}\.?))?$`, 'iu');
const LETTER_THEN_BOX = new RegExp(String.raw`^(?<name>.*?[^${DIGIT}\s])\s+(?<number>${DIGIT}+(?:[A-Za-z]|\s(?:[AC-Zac-z]|B(?=\s+0${DIGIT}))))\s+(?<box>${DIGIT}+)$`, 'u');   // "Inktstraat 3 A 0503", "12B 3", "3 B 0502"; "14 b 7" is a box
const STREET_WITH_BOX = new RegExp(String.raw`^(?<name>.*[^${DIGIT}\s]{3})\s+(?<box>[A-Z]${DIGIT}[${DIGIT}.]*)$`, 'u');   // "Rue des Brouillons A722": a block and a flat, no house number
const TOWN_AFTER = new RegExp(String.raw`^(.*\s${HOUSE_NO}),?\s+[1-9]${DIGIT}{3}\s+[^${DIGIT}\s][^${DIGIT}]*$`, 'u');   // "Rue Modèle Exemple 48 2800 Mechelen"
const NUMBER_FIRST = new RegExp(String.raw`^(?<number>${HOUSE_NO}),?\s+(?<name>(?:avenue|av\.?|rue|boulevard|bd\.?|chauss[ée]e|place|square|clos|all[ée]e|quai|dr[èe]ve|chemin|parvis|impasse|venelle|sentier|cours|galerie|passage)\s[^${DIGIT}]*?[^${DIGIT}\s])(?<word>,?\s+${LONG_WORD}${END}\.?(?:\s*(?<box>\S+))?)?(?:,?\s+[1-9]${DIGIT}{3}\s+[^${DIGIT}]+)?$`, 'iu');   // "22-24 Avenue X", "12 Avenue X bte 3, 2000 Antwerpen"
const MONTH = '(?:janvier|januari|f[ée]vrier|februari|mars|maart|avril|april|mai|mei|juin|juni|juillet|juli|ao[ûu]t|augustus|septembre|september|octobre|oktober|novembre|november|d[ée]cembre|december)';
const DATED = new RegExp(String.raw`(?<![\p{L}\p{N}_])${MONTH} ((?:18|19|20)${DIGIT}{2})${END}`, 'iu');   // "Place du 8 Mai 1945": the year is the street's
const DAY = new RegExp(String.raw`^.*${DIGIT}+(?:er)? ${MONTH}$`, 'iu');   // "Rue du 8 Mai", and the 1945 a reader took for its number
const YEAR = '\ue000';   // stands for that year while the rest is read
const LONGEST = 200;     // characters of an address that is read; a longer text is no address
const RANGE_WITHIN = 10;   // 218/224 is two numbers of one building; 12/60 is a house and its box
const LETTER_AFTER_SPACE = new RegExp(String.raw`(${DIGIT})\s+([A-Za-z])${END}`, 'gu');
const SPACE = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;   // what Python's split() takes for white space

type Part = string | null;

function clean(value: string | null | undefined): Part {
  // One line of plain characters: full-width digits and letters become the ordinary ones.
  return value == null ? null : String(value).normalize('NFKC').replaceAll('\ufeff', '').split(SPACE).filter(Boolean).join(' ') || null;
}

/** A box without the word for it, however often it is said: "bus 0306" is "0306". What is
 *  left when only the word remains is kept: box "B" is a box. A box of nothing but zeros and
 *  signs ("0", "-") is a field nobody filled in, and none: two flats of one building that both stood
 *  under box 0 would be made one home. */
function boxOf(value: Part): Part {
  while (value) {
    const rest = value.replace(BOX_PREFIX, '');
    if (!rest || rest === value) break;
    value = rest;
  }
  return value && !/^[\s0./-]+$/.test(value) ? value : null;
}

/** A house number as one token: "12 a" is "12A", "47 - 49" is "47-49". */
function numberOf(value: Part): Part {
  return value === null ? null : value.replace(LETTER_AFTER_SPACE, '$1$2').replace(/\s*-\s*/g, '-').toUpperCase();
}

/** Two house numbers written with a slash, as one number ("126/128" is 126-128); null when what
 *  follows the slash is a box. Numbers of one building are on one side of the street, both odd or
 *  both even, the second a little higher. Read as a box, the flats of such a building would
 *  all be "126, box 128" and become one home. */
function rangeOf(number: string, slash: string | undefined): Part {
  if (!slash || !/^[1-9][0-9]*$/.test(number) || !/^[1-9][0-9]*$/.test(slash)) return null;
  const up = Number(slash) - Number(number);
  return up > 0 && up <= RANGE_WITHIN && up % 2 === 0 ? `${number}-${slash}` : null;
}

/** The house number and the box a pattern found. */
function split(found: Record<string, string | undefined>): [string, Part] {
  const number = numberOf(found.number!)!;
  const both = rangeOf(number, found.slash);
  if (both) return [both, null];
  const more = found.slash ? NUMBER_WITH_BOX.exec(found.slash) : null;
  const range = more ? rangeOf(number, more.groups!.number) : null;
  if (range) return [range, split(more!.groups!)[1]];   // "12/14 bte 3"
  return [number, boxOf(found.box || found.slash || found.lettered || found.letter || found.dash || null)];
}

/** The street, the house number and the box, wherever the portal put them. Read again until a
 *  reading changes nothing: the site stores the parts and the run parses them once more, and
 *  parts made of parts must be the same parts. */
export function addressParts(street: string | null | undefined, number: string | null | undefined, box: string | null | undefined): [Part, Part, Part] {
  let parts = partsOf(street, number, box);
  for (let i = 0; i < 4; i++) {
    const again = partsOf(...parts);
    if (again.every((p, n) => p === parts[n])) break;
    parts = again;
  }
  return parts;
}

function partsOf(street: string | null | undefined, number: string | null | undefined, box: string | null | undefined): [Part, Part, Part] {
  let [s, n] = [clean(street), clean(number)];
  const b = boxOf(clean(box));
  if ([s, n, b].some((x) => x !== null && [...x].length > LONGEST)) return [s, n, b];
  if (s && n && b === null && /^(?:18|19|20)\p{Nd}{2}$/u.test(n) && DAY.test(s)) [s, n] = [`${s} ${n}`, null];
  const year = s ? DATED.exec(s) : null;                       // the year of a dated street is no house number
  if (!year) return takenApart(s, n, b);
  const at = year.index + year[0].length - year[1]!.length;
  const [street_, number_, box_] = takenApart(s!.slice(0, at) + YEAR + s!.slice(at + year[1]!.length), n, b);
  return [street_ === null ? null : street_.replaceAll(YEAR, year[1]!), number_, box_];
}

function takenApart(street: Part, number: Part, box: Part): [Part, Part, Part] {
  let [s, n, b] = [street, number, box];
  if (n) {
    n = n.replace(NUMBER_SAID, '');
    if (/^[\s0./-]+$/.test(n)) n = null;                         // "0" and "-": a field nobody filled in
  }
  if (s && n && /\p{Nd}\s*[-/]$/u.test(s)) [s, n] = [s + n, null];   // "Avenue Modèle 12 -" and 14
  const first = s ? NUMBER_FIRST.exec(s) : null;
  if (first && (n === null || (first.groups!.word && !first.groups!.box && b === null))) {
    const name = n || first.groups!.box ? first.groups!.name! : first.groups!.name! + (first.groups!.word ?? '');   // "12 Rue du Bus" is a street
    [s, n, b] = [name, numberOf(first.groups!.number!), b || boxOf(first.groups!.box ?? null) || boxOf(n)];
  }
  const town = s ? TOWN_AFTER.exec(s) : null;
  if (town) s = town[1]!;
  if (n && b && /^(?:0+\p{Nd}*[^\p{Nd}A-Za-z]|[A-Za-z])/u.test(n) && /\p{Nd}/u.test(n) && /^[1-9]\p{Nd}*[A-Za-z]?$/u.test(b)) [n, b] = [b, n];   // each in the other's field: no house number is "03/208" or "B2.4"
  const whole = n;                                               // the number as written, which may be the box, and the box in it
  let own: Part = null;
  const both = n && b === null && !WHOLE_NUMBER.test(n) ? NUMBER_WITH_BOX.exec(n) : null;
  if (both) [n, own] = split(both.groups!);
  n = numberOf(n);
  const tail = s ? LETTER_THEN_BOX.exec(s) ?? STREET_WITH_NUMBER.exec(s) : null;
  if (tail) {
    const name = tail.groups!.name!.replace(NAME_SAID, '');
    let [there, inStreet] = split(tail.groups!);
    const again = inStreet ? new RegExp(String.raw`^(\S+)\s+${there}$`, 'iu').exec(inStreet) : null;
    if (again) inStreet = again[1]!;                             // "35/001 35": the number said again after its box
    else if (inStreet && n !== null && n !== there && numberOf(inStreet) === there) inStreet = null;   // "30/bus 30" beside a box 302: and here in its place
    if (n === null) return [name, there, b || inStreet];         // "Proefstraat 36", "Modelstraat 84 bus 0306", "Rue de la Page 18 bte 7"
    if (tail.groups!.word && b === null) return [name, there, own && n === there ? own : boxOf(whole)];   // "Nerfstraat 7 bus" and 202: what follows the word is the box
    if (n === there) return [name, there, b || own || inStreet];   // the number said twice
    if (there.split('-').includes(n)) return [name, n, b || own || inStreet];   // one number of a building with several: that one
    if (b === null && (inStreet === null || foldBox(boxOf(whole)) === foldBox(inStreet))) return [name, there, inStreet || boxOf(whole)];   // the house number is in the street, so "number" is the box
    // A number, a box and a street that ends in a number: the street is named that way.
  } else if (s && n === null) {
    const flat = STREET_WITH_BOX.exec(s);
    if (flat && (b === null || b === flat.groups!.box)) return [flat.groups!.name!, null, flat.groups!.box!];
  }
  if (n) [s, n] = [s && (s.replace(NAME_SAID, '') || null), n.replace(/^0+(?=[1-9]\p{Nd}*[A-Za-z]?$)/u, '')];   // "012" is 12, and a street before "nr." is without it
  return [s, n, b || own];
}

const DWELLING = String.raw`(?:kamer|chambre|studio|flat|unit|lot|blok|bloc|block|verd[\p{L}\p{N}_]*|verdieping|[ée]tage|[ée]t|gelijkvloers|glv|rez\S*|rdc|niveau|niv|bis|ter|quater|nr|no|n°|ingang|entr[ée]e|residentie|r[ée]sidence|res)`;
const NUMBER_LEFT = new RegExp(String.raw`${DIGIT}\S*\s*[\-,\/]?\s*(?:${BOX_WORD}|${DWELLING}${END})`, 'iu');
const ORDINAL = new RegExp(String.raw`^[^${DIGIT}]*${DIGIT}+(?:er|re|e|ème|eme|è|de|ste)$`, 'iu');
const A_NUMBER = new RegExp(String.raw`^(?:${HOUSE_NO}(?:\s*[+,&]\s*${HOUSE_NO})*|${HOUSE_NO}\s?(?:bis|ter|quater)|z\/?n)$`, 'iu');

/** An address that, read, still looks like one that was not: something with a digit in it at the end
 *  of the street, or before a word for a box, a floor or a block ("Nerfstraat 7 bus" was one, and
 *  "Nerfstraat 7 kamer" would be), or a house number that is none or that runs backwards. A number
 *  inside a street's name is its own (Rue du 11 Novembre, Avenue des 7 Bonniers, Rue Leopold 1er).
 *  Said on Health, so a shape no case in schema/address-cases.json knows is seen the day a portal
 *  first writes it. */
export function looksMisread(street: Part, number: Part): boolean {
  if (street) {
    const plain = street.replace(new RegExp(DATED, 'giu'), '');
    const end = /\p{Nd}\S*$/u.exec(plain);
    if ((end && !ORDINAL.test(plain)) || NUMBER_LEFT.test(plain)) return true;
  }
  if (!number) return false;
  const back = /^([0-9]+)-([0-9]+)$/.exec(number);
  return back ? Number(back[2]) < Number(back[1]) : !A_NUMBER.test(number);
}

function fold(text: string): string {
  const plain = text.normalize('NFKD').replace(/\p{M}/gu, '');   // accents off
  return plain.toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim();
}

/** A box as the key spells it: '' for no box, null for a box nothing can be made of. Leading
 *  zeros go (0306 is 306). A dot between two short numbers is floor.flat, which the register
 *  writes as four digits (03.02 is 0302); a flat 0 is not that. A minus in front is a basement
 *  and is kept; a slash and a hyphen are kept as they are, since nothing shows they mean what a
 *  dot means. */
function foldBox(box: Part): string | null {
  if (!box) return '';
  let text = String(box).normalize('NFKC').toLowerCase().replace(/[^0-9a-z./-]/g, '');
  text = text.replace(/([./-])[./-]+/g, '$1').replace(/^[./]+|[./]+$/g, '').replace(/-+$/, '');
  text = text.replace(/(?<![0-9])0+(?=[0-9])/g, '');
  if (!/[0-9a-z]/.test(text)) return null;
  const floorFlat = /^(-?)([0-9]{1,2})\.([0-9]{1,2})$/.exec(text);
  if (floorFlat && Number(floorFlat[3])) return `${floorFlat[1]}${Number(floorFlat[2]) * 100 + Number(floorFlat[3])}`;
  return text;
}

/** One string per address: equal exactly when the address is. Null when the postcode, the
 *  street or the number is not known or cannot be read (no digit in the number, a box of
 *  characters nothing can be made of), and never a guess. Takes parts as `addressParts` gives
 *  them. */
export function addressKey(postcode: string | null | undefined, street: Part, number: Part, box: Part): string | null {
  const code = String(postcode ?? '').normalize('NFKC').replace(/[^0-9]/g, '');
  if (code.length !== 4 || !street || !number) return null;
  const name = fold(street);
  const house = String(number).normalize('NFKC').toLowerCase().replace(/[^0-9a-z]+/g, '-').replace(/^-+|-+$/g, '');   // 12+14 is 12-14, not 1214
  const flat = foldBox(box);
  if (!name || !/[0-9]/.test(house) || flat === null) return null;
  return [code, name, house, flat].join('|');
}
