// What a line under a row may not name because the row already shows it: the bedrooms and the
// living m², by the judges' own rule for a standout (house/schema.py `_standout`, its `_BEDROOMS`
// and its m² check), ported here for the fit notes that stand in for a standout (lib/draw.ts
// standLine). Read case-blind, each area in its stretch of the phrase, between two commas, "and"s
// or "with"s: "300 m² plot", "two terraces, 8 m² and 5 m²" and a "terrace behind one bedroom" stay,
// as they do for the judges. The two are tested on the same cases, schema/standout-cases.json.
//
// Python reads \w, \d and \b by Unicode, JavaScript by ASCII even with the u flag, so here a word
// character is a letter, a number or "_" (Python's \w), a digit any decimal digit (Python's \d),
// and \b is written as the side of a word it stands on.

const W = String.raw`[\p{L}\p{N}_]`;
const START = `(?<!${W})`;    // \b where a word begins
const END = `(?!${W})`;       // \b where a word ends, and (?!\w)
const NUMBER = String.raw`(?:\p{Nd}+(?:[.,]\p{Nd}+)*|one|two|three|four|five|six|seven|eight|nine|ten)`;

const BEDROOMS = new RegExp(String.raw`(?<!off )(?<!from )(?<!of )(?<!in )(?<!to )(?<!per )(?<!by )${START}${NUMBER}${END}[\s-]*`
  + String.raw`(?:(?!(?:a|an|the|per|for|in|on|of|to|each|every)${END})[a-z]+[\s-]+)?`
  + String.raw`(?:beds?|bedrooms?|bdrms?|slaapkamers?|chambres?)${END}`, 'iu');
const KWH = new RegExp(String.raw`kwh(?:\s*(?:/|per)\s*m[²2]${END})?`, 'giu');          // with its "/m²", which is no area
const PER_M2 = new RegExp(String.raw`(?:/|${START}per\s+)m[²2]${END}`, 'giu');           // a price per m²
// Python's [^\W\d_]: a word character that is no decimal digit and no "_".
const AREA = new RegExp(String.raw`(?<![\p{L}\p{Nl}\p{No}])(?:m[²2]|sqm|sq\.?\s?m|square\s+met(?:re|er)s?)${END}`, 'giu');
const PART = new RegExp(String.raw`${START}(?:plot|garden|terrace|roof\s+terrace|balcony|balconies|patio|courtyard|yard|land|grounds|lot|meadow|`
  + String.raw`orchard|woods?|woodland|pond|pool|cellar|basement|attic|mezzanine|garage|carport|parking|workshop|atelier|`
  + String.raw`annexe?|shed|barn|stables?|storage|office|veranda|conservatory|(?:living\s+|bed|bath)?rooms?|kitchen|hall|`
  + String.raw`tuin|terras|perceel|grond|kelder|zolder|jardin|terrasse|terrain|cave|grenier)s?${END}`, 'iu');
const LIVING = new RegExp(String.raw`${START}(?:living(?!\s+rooms?${END})|habitable|bewoonbare|total|floor\s*area|floorspace|inside|indoors)${END}`, 'iu');
const BETWEEN = /[,;&|]|\s[-–—]\s|\s(?:and|with|plus|or|but|incl\.?|including)\s/giu;

/** What the row shows that a phrase names, as the judges are told it: "the bedrooms", "the m²". */
export type NamedOnTheRow = 'the bedrooms' | 'the m²';

/** Which of the bedrooms and the living m² a phrase names. */
export function namesTheRow(s: string): NamedOnTheRow[] {
  const rest = s.replace(KWH, ' ').replace(PER_M2, ' ');
  // An area measures the part its stretch names, or a part named before it ("two terraces, 8 m²
  // and 5 m²"), and never the living space. The home's own m² is an area with no part.
  const homeM2 = stretches(rest, AREA).some(([at, p]) => LIVING.test(p) || !(PART.test(p) || PART.test(rest.slice(0, at))));
  return [...(BEDROOMS.test(s) ? ['the bedrooms' as const] : []), ...(homeM2 ? ['the m²' as const] : [])];
}

/** Each match, by where it starts, with the stretch of the phrase it stands in. */
function stretches(s: string, pattern: RegExp): Array<[number, string]> {
  const cuts = [0, ...[...s.matchAll(BETWEEN)].flatMap((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]), s.length];
  const spans: Array<[number, number]> = [];
  for (let i = 0; i < cuts.length; i += 2) spans.push([cuts[i]!, cuts[i + 1]!]);
  return [...s.matchAll(pattern)].flatMap((m) => {
    const at = m.index ?? 0;
    return spans.filter(([a, b]) => a <= at && at < b).map(([a, b]): [number, string] => [at, s.slice(a, b)]);
  });
}
