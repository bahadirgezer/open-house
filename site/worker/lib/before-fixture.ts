// Test only. The places of a made-up hunt from before places (lib/places.ts fromBefore), tests/fixtures/places-before.json, which both suites read: Lena
// and Tom's Station and Centre under the two ids of then, and the lists they make.

import { readFileSync } from 'node:fs';
import { fromWire, type WirePlace } from './places-fixture.ts';
import type { Place } from './places.ts';

export const FIXTURE = JSON.parse(readFileSync(new URL('../../../tests/fixtures/places-before.json', import.meta.url), 'utf8')) as {
  places: Record<'STATION' | 'CENTRE', WirePlace>;
  shapes: Array<{ name: string; before: boolean; inputs: 'same' | 'nearest' | 'all'; places: WirePlace[] }>;
};
export const STATION = fromWire(FIXTURE.places.STATION), CENTRE = fromWire(FIXTURE.places.CENTRE);
/** The hunt's places: Station, then Centre. */
export const BEFORE: Place[] = [STATION, CENTRE];
