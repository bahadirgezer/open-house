// What an ad's words say of the things its form has a box for, or should have: for the trail of a home (trail.ts), which puts the two side by
// side. Dutch, French and English, by pattern and sentence by sentence, with the sentence kept, so that whoever reads the page can judge the
// pattern too. It says nothing where it is not sure: a missed word costs a line on a page, a wrong one costs trust in it.
// house/garage.py reads a garage alone, for the lists' filter, and its answer is in each ad's data; this reads every parking place, and also
// whether it must be bought.

export interface Said<T> { n: T; quote: string }
/** `can`: at a price of its own, by choice or without a word about that. */
export interface Parking { how: 'must' | 'can' | 'in' | 'none'; price: number | null; quote: string }
export interface Tenant { how: 'let' | 'free'; until: string | null; quote: string }
export interface AdWords { kwh: Said<number>[]; bedrooms: Said<number>[]; parking: Parking | null; tenant: Tenant | null; sunny: Array<{ where: 'outside' | 'inside'; quote: string }>; elsewhere: string | null }

const MOST = 160;      // characters of a sentence that are shown
const WHOLE = 20_000, LONGEST = 1_500;      // of an ad, and of a sentence, that are read: a stranger wrote them, and a pattern may go over a sentence once for each word in it

/** The sentences of a text. A dot in "€ 28.000", "nr. 4" or "ca. 80" ends none. */
export function sentences(text: string): string[] {
  return text.slice(0, WHOLE).replace(/[’‘`´]/g, "'").replace(/\b(nr|ca|opp|app|incl|excl|max|min|env|gem|bv|resp)\.\s*/gi, '$1 ').split(/[.!?;](?=\s|$|\p{Lu})|\n+/u).map((s) => s.replace(/\s+/g, ' ').trim().slice(0, LONGEST)).filter(Boolean);
}
/** A sentence as it is shown: whole, or the part of it round what was found. */
function shown(s: string, at = 0): string {
  if (s.length <= MOST) return s;
  const from = Math.max(0, Math.min(at - MOST / 2, s.length - MOST)), a = from ? s.indexOf(' ', from) + 1 : 0, cut = s.slice(a, a + MOST), b = a + MOST < s.length ? cut.lastIndexOf(' ') : cut.length;
  return `${a ? '… ' : ''}${cut.slice(0, b)}${a + MOST < s.length ? ' …' : ''}`;
}

const NUMBERS: Record<string, number> = { een: 1, één: 1, eén: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, one: 1, two: 2, three: 3, four: 4, five: 5 };
const BEDROOMS = /(?<![\p{L}\d,./-])(\d|een|[eé]én|twee|drie|vier|vijf|zes|une|deux|trois|quatre|cinq|six|one|two|three|four|five)[\s-]+(?:[\p{L}-]+\s+){0,2}?(?:slaapkamers?|chambres?|bedrooms?|slpks?)(?![\p{L}])/giu;
/** Rooms that might be, that were, that come on top, or that are another home's. */
const NOT_ITS = /\bkan\b|kunnen|mogelijk|omgevormd|opgedeeld|oorspronkelijk|vroeger|potentieel|\btot appartementen\b|\bextra\b|bijkomende|possib|pourrai|pouvant|transform|aménageable|supplémentaire|à l'origine|initialement|\bcould\b|\bcan be\b|convert|potential|additional|original|\b(?:or|of|ou) (?:\d|two|three|twee|drie|deux|trois)\b|\b(?:one|een|une) (?:and|en|et) (?:two|twee|deux)\b|\bstudio(?:'?s)?\b|\bunits\b|\d\s*(?:à|-|of|ou|or|tot|to)\s*\d\s*(?:slaapkamer|chambre|bedroom)|\d, \d (?:en|et|and|of|ou|or) \d|\bresidentie\b|\brésidence\b|\bappartementen\b|\bappartements\b|\bapartments\b|beschikbaar|\bdisponibles?\b/i;

/** What the law or a renovation asks for, or would bring, is not what the home uses. */
const NOT_NOW = /(?:renovatie|renovation|energie)[\s-]?(?:verplichting|plicht|obligation)|obligation de rénov|renoveren (?:tot|naar|binnen)|\bbinnen (?:de )?(?:\d+|vijf|zes) jaar|\bwithin (?:\d+|five|six) years|\bdans les (?:\d+|cinq|six) ans|\btot (?:minstens |minimaal |maximaal |max )?(?:een )?(?:epc|peb|label|klasse)|\bna (?:de )?(?:\w+ )?(?:werken|renovatie|verbouwing)|\baprès (?:les )?(?:travaux|rénovation)|\bafter (?:the )?(?:works?|renovation)|haalbaar/i;
const KWH = /(?<![\d.,])(\d{2,5}(?:[.,]\d{1,2})?)\s*kwh\s*\/?\s*\(?\s*m\s*(?:²|2|\^2)/gi;

/** Places for bicycles are not what a buyer with a car asks about. */
const BICYCLES = /\b(?:bicycle|bike|fietsen?)[\s-]*(?:parking|parkeerplaats|staanplaats|stalling)\w*(?: spaces?| places?)?|(?:parking|emplacement)s? (?:à|pour|de) vélos/gi;
const PLACE = /garage|parkeerplaats|parkeerkelder|staanplaats|carport|\bparking\b|emplacement/i;
const SURE = /niet verplicht|noch verplicht|geen verplicht|zonder verplicht|(?:pas|non)[ -]obligatoire|sans obligation|not (?:mandatory|compulsory|required|obligatory)|no obligation/i;
const PLACES = '(?:garage(?:box)?|parkeerplaats|autostaanplaats|staanplaats|carport|parking|emplacement)(?:en|s)?';
/** A duty in a sentence that also gives a place's price is to buy it: so in all twenty such ads that were read. */
const DUTY = /(?<!\b(?:epc|peb|attest|asbestattest|keuring)\s)(?:verplicht(?!ing)(?!e? te renov)|obligatoire|mandatory|compulsory)/i;
/** Without a price it has to be said of the place itself: an ad has other duties in the same sentence (a certificate, a renovation). */
const MUST = new RegExp([`verplichte?\\s+(?:[\\p{L}]+\\s+){0,3}(?:aan te kopen|aangekocht|aankoop|afname|af te nemen|(?:mee|bij) te kopen|te kopen)`, `(?:aankoop|afname)[^.,]{0,60}\\sverplicht(?!ing)`, `verplichte\\s+(?:[\\p{L}]+\\s+)?${PLACES}`,
  `${PLACES}\\s*(?:\\([^)]*\\)\\s*|,\\s*)?(?:is |zijn |wordt |worden )?verplicht(?!ing)(?! te renov)`, `\\bdien(?:t|en)\\b[^.]*gekocht`, `\\bmoet(?:en)?\\b[^.]*gekocht`,
  `(?:achat|acquisition)[^.,]{0,60}\\sobligatoire`, `obligatoire(?:ment)?\\s+(?:[\\p{L}'’]+\\s+){0,3}(?:achet|acqu|achat)`, `(?:acquérir|acheter)\\s+obligatoirement`, `${PLACES}\\s*(?:\\([^)]*\\)\\s*|,\\s*)?(?:est |sont )?obligatoire`, `doi(?:t|vent) être (?:acheté|acquis)`,
  `(?:mandatory|compulsory|obligatory)\\s+(?:[\\p{L}]+\\s+){0,2}(?:purchase|parking|garage)`, `(?:purchase|parking|garage|space|box)\\s+(?:[\\p{L}]+\\s+){0,3}(?:is|are)\\s+(?:mandatory|compulsory|obligatory)`, `must be (?:bought|purchased)`, `\\((?:verplicht|obligatoire|mandatory|compulsory)\\b`, `${PLACES}\\s+(?:&|and|en|et)\\s+(?!epc|peb)[\\p{L}]+\\s+(?:verplicht(?!ing)|obligatoires?|mandatory|compulsory)`].join('|'), 'iu');
/** Possible to buy or to rent, or a place that is possible; not whatever else is possible in the same sentence. */
const MAY = new RegExp([`mogelijkheid[^.,]{0,60}(?:koop|kopen|verwerv|verkrij|huur|huren)`, `mogelijkheid (?:tot|voor|op|van)\\s+(?:[\\p{L}]+\\s+){0,3}${PLACES}`, `${PLACES}\\s+(?:is |zijn |ook )?mogelijk\\b(?! te )`, `possibilité[^.,]{0,40}(?:ach[ae]t|acqu|louer|location)`, `possibilité (?:de |d')(?:[\\p{L}]+\\s+)?${PLACES}`].join('|'), 'iu');
const CAN = /optione|\boptie\b|gekocht (?:kan|kunnen) worden|\bk(?:an|unnen)\b[^.]*gekocht|(?:bij|aan) te kopen|(?:apart|afzonderlijk) (?:te koop|verkrijgbaar)|te koop (?:voor|aan|vanaf)|niet inbegrepen|niet in de prijs|\ben option\b|en sus\b|en supplément|peut être (?:acheté|acquis)|à acquérir|non compris|ne comprend pas|\boptional|for purchase|can be (?:bought|purchased)|extra cost|not included|separately|sold apart/i;
const IN = /inbegrepen|inclusief|\bincl\b|\bincluded\b|\bcompris|\binclus|hoort bij|horen bij/i;
const NONE = /\b(?:geen|zonder) (?:eigen )?(?:garage|parking|parkeerplaats|autostaanplaats|staanplaats)(?!\s*(?:probl|zorg))|\b(?:pas de|sans) (?:garage|parking)|\bno (?:garage|parking)/i;
const PRICE = /€\s?(\d{1,3}(?:[., ]\d{3})+|\d{4,6})|(\d{1,3}(?:[., ]\d{3})+|\d{4,6})(?:,\d{2})?\s?(?:€|eur\b|euro)/gi;
const PLACE_PRICE = [5_000, 90_000] as const;      // a parking place's own price; a home's is above it (house/garage.py)
/** A second place, on top of the one it speaks of elsewhere. */
const SECOND = /\b(?:tweede|2de|2e|second|deuxième|2ème|nog meer)\b|\b(?:extra|bijkomende|additional) (?:garage|parkeer|staan|autostaan|parking)/i;
const may = (s: string): boolean => CAN.test(s) || MAY.test(s);
const ORDER: Array<[Parking['how'], (s: string) => boolean]> = [
  ['must', (s) => (MUST.test(s) || (DUTY.test(s) && priceOf(s) !== null)) && !SURE.test(s)], ['can', (s) => may(s) || (priceOf(s) !== null && !SURE.test(s))], ['in', (s) => IN.test(s)], ['none', (s) => NONE.test(s)]];

const LET = /(?<!te |worden )\bverhuurd\b(?! worden| kan| kunnen)|huurcontract|huurovereenkomst|lopende huur|\bloué(?:e|s)?\b|bail (?:en cours|jusqu|se termin)|\b(?:is|currently|presently) (?:let|rented|leased)\b|\btenant in place\b|\blease (?:until|runs)/i;
const NOT_LET = /kan (?:\w+ )?(?:worden )?verhuurd|verhuurd worden|(?:niet|nooit) verhuurd|(?:peut|pourra(?:it)?) être loué|facilement loué|non loué|(?:can|could) be (?:let|rented|leased)|not (?:let|rented)|garage[^.]*verhuurd|verhuurd geweest|\b(?:geen|zonder|sans|aucun|no) (?:[\p{L}]+ )?(?:huur|bail|lease|tenant)|zonnepane|panneaux|solar|huur[\p{L}]+ (?:is )?mogelijk|(?:was|werd|were) (?:steeds |altijd )?(?:verhuurd|let|rented)/iu;
const FREE = /\bvrij (?:bij|op|van gebruik|voor gebruik|van huur\w*)|\blibre de (?:tout )?bail|\bvrij vanaf|beschikbaar (?:bij|vanaf) akte|\blibre (?:à l'acte|d'occupation|de suite|immédiatement|au compromis)|\bavailable (?:at|upon|on) (?:the )?(?:deed|signing)|\bvacant\b/i;
const UNTIL = /(?:\btot(?: en met)?|\buntil|jusqu'?(?:au|à|en)?|expir(?:es|ing) on|ends? on|(?:eindigt|loopt af|vervalt) op|prenant fin le|échéance(?: le)?)\s+((?:\d{1,2}(?:er)?[\s/.-]+)?(?:\p{L}+|\d{1,2})[\s/.-]+20\d\d)/iu;

const OUTSIDE = "terras(?:je|sen)?|terrace|terrasse|tuin(?:tje)?|garden|jardin|balkon|balcony|balcon|koer|patio";
const SUNNY = '(?:zonnige?|zonovergoten|zonrijke?|sunny|sun-drenched|sun-soaked|ensoleillée?s?)';
const SUN_OUT = new RegExp(`${SUNNY}\\s+(?:[\\p{L}-]+\\s+){0,2}(?:[\\p{L}]*)(?:${OUTSIDE})|(?:${OUTSIDE})\\s+(?:[\\p{L}'-]+\\s+){0,3}${SUNNY}`, 'iu');
const SUN_IN = /licht(?:rijke?|overgoten)|lichtinval|(?:veel|zee van|baadt in het) (?:natuurlijk )?licht|licht van 's (?:morgens|ochtends)|\bbright\b|light-filled|filled with light|natural light|\blumineu(?:x|se)s?\b|luminosité|baigné(?:e)? de lumière/i;

/** "Weinig lichtinval", "pas très lumineux", "natural light is limited". */
const NOT_SUN = /\b(?:geen|weinig|nauwelijks|niet|peu|pas|no|not|little|lacks?)\s+(?:[\p{L}'-]+\s+){0,3}(?:zon|licht|natuurlijk licht|sun|ensol|bright|light|natural light|lumi)|\b(?:light|licht(?:inval)?|luminosité)\s+(?:is\s+|est\s+)?(?:limited|beperkt|limitée?)|\bbeperkte? (?:licht|zon)/iu;

const ELSEWHERE = /\b(?:foto'?s?|photos?|beelden|images)\b[^.]*\b(?:gelijkaardig|soortgelijk|vergelijkbaar|identieke?|ander appartement|similaires?|identiques?|autre appartement|another (?:flat|apartment|unit)|(?:a|an) (?:similar|identical))\b/i;

function priceOf(s: string): number | null {
  for (const m of s.matchAll(PRICE)) { const n = Number((m[1] ?? m[2])!.replace(/[., ]/g, '')); if (n >= PLACE_PRICE[0] && n <= PLACE_PRICE[1]) return n; }
  return null;
}
/** Each number once, with the first sentence that gives it. */
function numbers(all: string[], pattern: RegExp, read: (m: RegExpMatchArray) => number | null, not?: RegExp): Said<number>[] {
  const out = new Map<number, string>();
  for (const s of all) if (!not?.test(s)) for (const m of s.matchAll(pattern)) { const n = read(m); if (n !== null && !out.has(n)) out.set(n, shown(s, m.index)); }
  return [...out].map(([n, quote]) => ({ n, quote }));
}

/** What a rewrite changed, sentence by sentence: those that went and those that came. One that only moved is neither. */
export function rewrite(before: string, now: string): { went: string[]; came: string[] } {
  const [a, b] = [sentences(before), sentences(now)], not = (its: string[]) => { const has = new Set(its.map((s) => s.toLowerCase())); return (s: string) => !has.has(s.toLowerCase()); };
  return { went: a.filter(not(b)), came: b.filter(not(a)) };
}

export function wordsOf(text: unknown): AdWords {
  const all = typeof text === 'string' ? sentences(text) : [], first = (p: RegExp, not?: RegExp): string | null => { const s = all.find((q) => p.test(q) && !not?.test(q)); return s ? shown(s, s.search(p)) : null; };
  let parking: Parking | null = null;
  const places = all.filter((q) => PLACE.test(q.replace(BICYCLES, '')));
  const included = places.some((q) => IN.test(q) && !may(q) && !MUST.test(q) && priceOf(q) === null);
  for (const [how, is] of ORDER) {
    const s = places.find((q) => is(q) && !(how === 'can' && included && SECOND.test(q)));
    if (s) { parking = { how, price: how === 'must' || how === 'can' ? priceOf(s) : null, quote: shown(s, s.search(PLACE)) }; break; }
  }
  const lets = all.filter((q) => LET.test(q) && !NOT_LET.test(q) && !FREE.test(q)), dated = lets.find((q) => UNTIL.test(q)), let_ = dated ?? lets[0], free = first(FREE);
  const out = first(SUN_OUT, NOT_SUN), inside = first(SUN_IN, NOT_SUN);
  return {
    kwh: numbers(all, KWH, (m) => Number(m[1]!.replace(',', '.')), NOT_NOW),
    bedrooms: numbers(all, BEDROOMS, (m) => NUMBERS[m[1]!.toLowerCase()] ?? (/^[1-9]$/.test(m[1]!) ? Number(m[1]) : null), NOT_ITS),
    parking,
    tenant: let_ ? { how: 'let', until: dated ? UNTIL.exec(dated)![1]! : null, quote: shown(let_) } : free ? { how: 'free', until: null, quote: free } : null,
    sunny: [...(out ? [{ where: 'outside' as const, quote: out }] : []), ...(inside ? [{ where: 'inside' as const, quote: inside }] : [])],
    elsewhere: first(ELSEWHERE),
  };
}
