// The energy label's scales, and which of the labels that a home's ads state goes with their energy use.

export type Region = 'flanders' | 'brussels';

/** house/judge.py ENERGY_SCALES, whose words the judges read: each letter up to its number in kWh/m² a year, and the last one above. */
export const SCALES: Record<Region, { bands: Array<[string, number]>; last: string }> = {
  flanders: { bands: [['A+', 0], ['A', 100], ['B', 200], ['C', 300], ['D', 400], ['E', 500]], last: 'F' },
  brussels: { bands: [['A', 45], ['B', 95], ['C', 150], ['D', 210], ['E', 275], ['F', 345]], last: 'G' },
};

/** The region of a postcode (house/listing.py region_of); null outside the two whose scales are here. */
export function regionOf(postcode: unknown): Region | null {
  const n = Number(postcode);
  return n >= 1000 && n <= 1299 ? 'brussels' : (n >= 1500 && n <= 3999) || (n >= 8000 && n <= 9999) ? 'flanders' : null;
}

const letterOf = (region: Region, kwh: number): string => SCALES[region].bands.find(([, top]) => kwh <= top)?.[0] ?? SCALES[region].last;

/** Whether a label may stand for a number: an ad rounds its number, so one within 1 of a limit goes with either letter. A + or - in Brussels is a part of its letter. */
export function goesWith(region: Region, label: string, kwh: number): boolean {
  const plain = region === 'brussels' ? label.replace(/[+-]+$/, '') : label.replace(/^A\++$/, 'A+').replace(/^([B-F])[+-]$/, '$1');
  return [kwh, kwh - 1, kwh + 1].some((k) => letterOf(region, k) === plain);
}

/** Of the labels the ads state, in their order, the first that goes with the energy use. The first of all where there is no energy use, the
 *  region has no scale here, or none goes with it. */
export function labelFor(labels: unknown[], kwh: number | null, postcode: unknown): unknown {
  const region = regionOf(postcode);
  const fits = kwh === null || region === null ? undefined : labels.find((l) => typeof l === 'string' && goesWith(region, l.trim().toUpperCase(), kwh));
  return fits ?? labels[0] ?? null;
}
