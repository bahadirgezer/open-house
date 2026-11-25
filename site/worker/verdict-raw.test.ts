// What the judges write for the rows of a list beyond the stored columns: a standout line and
// the facts of parking and tenancy. The run sends the judge's whole answer as `raw`, the site keeps
// it as it came, and the rows read both with json_extract.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, post, T0, testDb, verdict } from './lib/testdb.ts';

const RUN = { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 1 };
const P1 = { id: 'p_1', postcode: '2801', price: 485000, status: 'for_sale' };
const answer = (standout: string, facts: Record<string, unknown>) => ({
  tier: 'opportunity', score: 80, why: 'near the ring', tradeoffs: [], unknowns: [], red_flags: [], energy: null, standout, facts });
const LET = { parking: 'extra', parking_price: 25000, tenancy: 'let', let_until: '2027-06' };
const READ = `SELECT stage, json_extract(raw, '$.standout') AS standout, json_extract(raw, '$.facts.parking') AS parking,
  json_extract(raw, '$.facts.parking_price') AS parking_price, json_extract(raw, '$.facts.tenancy') AS tenancy,
  json_extract(raw, '$.facts.let_until') AS let_until FROM verdicts WHERE property_id = 'p_1' AND current = 1`;

const send = async (env: any, verdicts: Array<Record<string, unknown>>) => {
  const res = await post(env, '/api/ingest', { run: RUN, properties: [P1], inputs: [INPUT], verdicts });
  assert.equal(res.status, 200, await res.text());
};

test('the standout and the facts are kept in raw as the judge wrote them, and read back with json_extract', async () => {
  const { env, raw } = testDb();
  await send(env, [verdict({ stage: 'assess', tier: 'opportunity', raw: answer('Deep garden, 300 m² plot', LET) })]);
  assert.deepEqual({ ...(raw.prepare(READ).get() as any) },
    { stage: 'assess', standout: 'Deep garden, 300 m² plot', parking: 'extra', parking_price: 25000, tenancy: 'let', let_until: '2027-06' });
});

test("a home's row reads the final call's, which is its current verdict", async () => {
  const { env, raw } = testDb();
  await send(env, [
    verdict({ stage: 'assess', tier: 'opportunity', raw: answer('Top floor, terrace over the park', LET) }),
    verdict({ stage: 'final', tier: 'opportunity', raw: answer('Terrace over the park', { ...LET, parking_price: null }) }),
  ]);
  assert.deepEqual({ ...(raw.prepare(READ).get() as any) },
    { stage: 'final', standout: 'Terrace over the park', parking: 'extra', parking_price: null, tenancy: 'let', let_until: '2027-06' });
});

test('a verdict from before them has neither, as a screen has none: the row reads null', async () => {
  const { env, raw } = testDb();
  const { standout: _s, facts: _f, ...before } = answer('', {});
  await send(env, [verdict({ stage: 'assess', tier: 'opportunity', raw: before })]);
  assert.deepEqual({ ...(raw.prepare(READ).get() as any) },
    { stage: 'assess', standout: null, parking: null, parking_price: null, tenancy: null, let_until: null });
});
