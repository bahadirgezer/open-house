// How a home fits his taste, dimension by dimension: what the judge says, checked on the way
// in. An unknown is said as unknown, never guessed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANYWHERE, INPUT, OWNER_STATIONS, post, T0, testDb, verdict } from './lib/testdb.ts';
import { FIT, listHomes, propertyView } from './store.ts';
import { OWNER_HUNT } from './people.ts';

const RUN = { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 1 };
const P1 = { id: 'p_1', postcode: '2801', price: 485000, status: 'for_sale' };
const LISTING = { key: 'site-a:1', property_id: 'p_1', source: 'site-a', source_id: '1', url: 'https://x/1', data: {}, hash: 'h', row_hash: 'r' };
const known = (score: number, basis: string, note: string | null = null) => ({ score, basis, note });
const UNKNOWN = { score: null, basis: null, note: null };
const fit = (over: Record<string, unknown> = {}) => ({
  location: known(3, 'facts', '600 m from the ring'), space: known(3, 'facts'), light: known(4, 'photos', 'Glass across the back'),
  energy: known(3, 'facts', 'EPC B'), condition: known(4, 'photos'), outdoor: known(3, 'text'), price: UNKNOWN, ...over });
const send = async (env: any, v: Record<string, unknown>, expect = 200) => {
  const res = await post(env, '/api/ingest', { run: RUN, properties: [P1], listings: [LISTING], inputs: [INPUT], verdicts: [v] });
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return JSON.parse(text);
};

test('the seven dimensions of fit are stored as the judge gave them, unknowns included', async () => {
  const { env } = testDb();
  assert.deepEqual(FIT, ['location', 'space', 'light', 'energy', 'condition', 'outdoor', 'price']);
  await send(env, verdict({ fit: fit() }));
  const view = await propertyView(env, OWNER_HUNT, 'p_1');
  assert.deepEqual(JSON.parse(view!.verdict!.fit as string), fit());
  const { cards: [card] } = await listHomes(env, { hunt: OWNER_HUNT, stations: OWNER_STATIONS, ...ANYWHERE, tier: [], type: [], postcode: [], minPrice: null, maxPrice: null, beds: null, area: null,
    epc: [], parking: '', status: [], mine: [], source: [], sort: 'newest', page: 1 });
  assert.deepEqual(JSON.parse(card!.fit!), fit(), 'the list has it too: its notes stand in for the row\'s line while the judges give no standout');
});

test('a verdict may come without fit: a screener does not look that closely', async () => {
  const { env } = testDb();
  await send(env, verdict({ stage: 'screen', tier: 'no', score: 0 }));
  assert.equal((await propertyView(env, OWNER_HUNT, 'p_1'))!.verdict!.fit, null);
  await send(env, verdict({ stage: 'screen', tier: 'no', score: 0, fit: null }));
});

test('a fit that is not exactly the seven dimensions, each well formed, is refused whole', async () => {
  const { env, raw } = testDb();
  const { price: _price, ...six } = fit();
  const bad: Array<[string, unknown]> = [
    ['not an object', 'good'],
    ['a list', [3, 3, 4]],
    ['a dimension missing', six],
    ['a dimension nobody asked about', { ...fit(), view: known(4, 'photos') }],
    ['a score above four', fit({ light: known(5, 'photos') })],
    ['a score that is not a whole number', fit({ light: known(2.5, 'photos') })],
    ['a score as text', fit({ light: { score: '3', basis: 'photos', note: null } })],
    ['a score with nothing said about where it comes from', fit({ light: { score: 3, basis: null, note: null } })],
    ['a basis that is not one', fit({ light: known(3, 'a hunch') })],
    ['an unknown that still claims a basis', fit({ price: { score: null, basis: 'facts', note: null } })],
    ['a note that is a paragraph', fit({ light: known(3, 'photos', 'x'.repeat(81)) })],
    ['a field too many', fit({ light: { score: 3, basis: 'photos', note: null, sure: true } })],
  ];
  for (const [what, value] of bad) {
    const res = await send(env, verdict({ fit: value }), 400);
    assert.match(res.error, /fit/, what);
  }
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM properties').get() as any).n, 0, 'nothing from a refused batch is written');
});
