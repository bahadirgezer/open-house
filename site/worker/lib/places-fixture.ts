// Test only. The places fixture both suites read, tests/fixtures/places.json: two made-up places in Mechelen, the tests' own hunt's Station and Centre, the lists they make
// and homes measured to them. Excluded from tsconfig: the Worker never imports this.

import { readFileSync } from 'node:fs';
import type { From, Place, Point } from './places.ts';

/** A place as contract 2 sends it. */
export interface WirePoint { name: string | null; lat: number; lon: number; from?: From; key?: string }
export interface WirePlace { id: string; name: string; limit_km: number | null; added: number; points: WirePoint[] }

export const FIXTURE = JSON.parse(readFileSync(new URL('../../../tests/fixtures/places.json', import.meta.url), 'utf8')) as {
  note: string;
  places: Record<'SCHOOL' | 'STATION4' | 'WORK' | 'STATION' | 'CENTRE', WirePlace>;
  shapes: Array<{ name: string; before: boolean; inputs: 'same' | 'nearest' | 'pinned' | 'all'; places: WirePlace[] }>;
  homes: Array<{ name: string; lat: number | null; lon: number | null; place: string; km: number | null; past: boolean }>;
};

/** A place in the wire's shape as the site keeps it. */
export const fromWire = (w: WirePlace): Place => ({
  id: w.id, name: w.name, limitKm: w.limit_km, added: w.added,
  points: w.points.map((p): Point => (p.from ? { name: p.name, lat: p.lat, lon: p.lon, from: p.from, key: p.key } : { name: p.name, lat: p.lat, lon: p.lon })),
});

/** Each of the fixture's places by its name there: SCHOOL, STATION4, WORK, STATION and CENTRE. */
export const PLACE: Record<string, Place> = Object.fromEntries(Object.entries(FIXTURE.places).map(([k, w]) => [k, fromWire(w)]));
export const SCHOOL = PLACE.SCHOOL, STATION4 = PLACE.STATION4, WORK = PLACE.WORK, STATION = PLACE.STATION, CENTRE = PLACE.CENTRE;
/** The tests' own hunt's places: Station, then Centre. */
export const PAIR: Place[] = [STATION, CENTRE];
