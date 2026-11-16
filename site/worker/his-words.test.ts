// His own words and marks. Three rules, as for his clicks: what he writes is kept exactly and
// never changed; a model may only suggest; every change is his click, in the log.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, OWNERS, post, seedVerdicts, T0, testDb } from './lib/testdb.ts';
import {
  currentPreferences, currentScope, decideProposal, MARKS, marksOf, preferenceVersions, savePreferences, saveScope, setMark,
} from './store.ts';
import { OWNER_HUNT } from './people.ts';

const RUN = { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 1 };
const log = async (env: any) => ((await (await get(env, '/api/actions?after=0')).json()) as any).rows as any[];
/** The owner's hunt as the run reads it (contract 2, kind=hunts): its guidance and its search. */
const hisHunt = async (env: any) => ((await (await get(env, '/api/state?kind=hunts')).json()) as any).rows.find((h: any) => h.id === OWNER_HUNT);

test('a mark says one side of a home is good or bad; clearing it leaves nothing but the log', async () => {
  const { env, raw } = testDb();
  await post(env, '/api/ingest', { run: RUN, properties: [{ id: 'p_1' }, { id: 'p_2' }] });
  assert.ok(MARKS.includes('light') && MARKS.includes('parking') && MARKS.includes('price'));
  await setMark(env, OWNERS, 'p_1', 'light', 1, 100, '/');
  await setMark(env, OWNERS, 'p_1', 'parking', -1, 101);
  await setMark(env, OWNERS, 'p_1', 'light', -1, 102);                              // he changes his mind
  assert.deepEqual(await marksOf(env, OWNER_HUNT, 'p_1'), { light: -1, parking: -1 });
  await setMark(env, OWNERS, 'p_1', 'parking', 0, 103);                             // and takes one back
  assert.deepEqual(await marksOf(env, OWNER_HUNT, 'p_1'), { light: -1 });
  assert.deepEqual(await marksOf(env, OWNER_HUNT, 'p_2'), {});
  await assert.rejects(setMark(env, OWNERS, 'p_1', 'vibes', 1, 104), /mark/);
  await assert.rejects(setMark(env, OWNERS, 'p_1', 'light', 2 as 1, 105), /mark/);
  assert.deepEqual((await log(env)).map((r) => [r.kind, r.property_id, r.data.category, r.data.value, r.asked >= 2]),
    [['mark', 'p_1', 'light', 1, true], ['mark', 'p_1', 'parking', -1, true], ['mark', 'p_1', 'light', -1, true], ['mark', 'p_1', 'parking', 0, true]]);
  // A merge moves no mark: the home he marked is the one that stays, and its marks stay on it.
  const merge = (from: string, into: string) => post(env, '/api/ingest', { run: { ...RUN, id: 'r_2', started: T0 + 5, finished: T0 + 6 }, merges: [{ from, into }] });
  const away = await merge('p_1', 'p_2');
  assert.equal(away.status, 200);
  assert.equal(((await away.json()) as { held: unknown[] }).held.length, 1, 'the home he marked is not merged away: the merge is held');
  assert.equal((raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_1'`).get() as { merged_into: string | null }).merged_into, null);
  assert.equal((await merge('p_2', 'p_1')).status, 200);
  assert.deepEqual(await marksOf(env, OWNER_HUNT, 'p_1'), { light: -1 }, 'his marks are where he made them');
  assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM marks WHERE property_id = 'p_2'`).get() as any).n, 0);
});

test('what he writes is kept exactly as written, as a new version, and the old ones stay', async () => {
  const { env, raw } = testDb();
  const start = await currentPreferences(env, OWNER_HUNT);
  assert.deepEqual([start.version, start.author], [2, 'him']);
  assert.match(start.text, /Somewhere to leave the car, indoors or out\./);
  const words = '  Ground floor or a lift.\n\nNo busy road!!  \n- garden > terrace\n';
  const v = await savePreferences(env, OWNERS, words, 500, '/preferences');
  assert.equal(v, 3);
  assert.deepEqual(await currentPreferences(env, OWNER_HUNT), { version: 3, at: 500, author: 'him', text: words, proposal_id: null });
  assert.deepEqual((await preferenceVersions(env, OWNER_HUNT)).map((p) => [p.version, p.author]), [[3, 'him'], [2, 'him'], [1, 'him']]);
  assert.equal((await preferenceVersions(env, OWNER_HUNT))[1]!.text, start.text, 'the old words as they were');
  assert.deepEqual((await log(env)).map((r) => [r.kind, r.data]), [['prefer', { version: 3 }]]);
  await assert.rejects(savePreferences(env, OWNERS, '   \n ', 501), /preferences/);
  await assert.rejects(savePreferences(env, OWNERS, 'x'.repeat(20_001), 502), /preferences/);
  assert.equal(await savePreferences(env, OWNERS, words, 503), 3, 'saving the same words again makes no new version');
  assert.throws(() => raw.exec(`UPDATE preferences SET text = 'tidied'`), /never changed/);
  assert.throws(() => raw.exec(`DELETE FROM preferences`), /never deleted/);
  assert.deepEqual((await hisHunt(env)).guidance, { version: 3, at: 500, author: 'him', text: words });
});

test('a model can only suggest: a suggestion changes nothing until he accepts it, and nothing if he says no', async () => {
  const { env, raw } = testDb();
  const tidy = 'Ground floor or a lift. No busy road. A garden beats a terrace.';
  const batch = { run: RUN, proposals: [
    { id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, base_version: 2, text: tidy, diff: '- Ground floor…\n+ Ground floor or a lift.', rationale: 'Same meaning, three sentences' },
    { id: 'pr_2', kind: 'preferences', hunt: OWNER_HUNT, base_version: 2, text: 'Only villas.', diff: '+ Only villas.', rationale: 'A guess' },
    { id: 'pr_3', kind: 'scope', hunt: OWNER_HUNT, base_version: 1, text: JSON.stringify({ types: ['house'], postcodes: ['2800', '2801', '2811'], price_min: null, price_max: 520000, bedrooms_min: 2 }),
      diff: '+ 2811 Hombeek', rationale: 'Three of his last five yeses were just outside' },
  ] };
  assert.equal((await post(env, '/api/ingest', batch)).status, 200);
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 2, 'still his');
  assert.equal((await currentScope(env, OWNER_HUNT)).version, 1);

  assert.equal(await decideProposal(env, OWNERS, 'pr_2', 'rejected', 600), 'decided');
  assert.equal((await currentPreferences(env, OWNER_HUNT)).version, 2, 'a no leaves no trace in his words');
  assert.equal(await decideProposal(env, OWNERS, 'pr_1', 'accepted', 700), 'decided');
  assert.deepEqual(await currentPreferences(env, OWNER_HUNT), { version: 3, at: 700, author: 'accepted', text: tidy, proposal_id: 'pr_1' });
  assert.equal(await decideProposal(env, OWNERS, 'pr_1', 'accepted', 701), 'already');
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM preferences').get() as any).n, 3, 'accepted once');
  assert.equal(await decideProposal(env, OWNERS, 'pr_3', 'accepted', 800), 'decided');
  const scope = await currentScope(env, OWNER_HUNT);
  assert.deepEqual([scope.version, scope.author, scope.scope.postcodes, scope.scope.price_max], [2, 'accepted', ['2800', '2801', '2811'], 520000]);
  assert.deepEqual((await log(env)).map((r) => [r.kind, r.data.decision ?? r.data.version]),
    [['decide', 'rejected'], ['decide', 'accepted'], ['prefer', 3], ['decide', 'accepted'], ['scope', 2]]);

  // The run has no other way in: no batch can write his words or his search.
  for (const sneaky of [{ preferences: [{ text: 'mine now' }] }, { scopes: [{ json: '{}' }] }, { settings: [{ key: 'calibrated', value: '1' }] }]) {
    const res = await post(env, '/api/ingest', { run: RUN, ...sneaky });
    assert.equal(res.status, 400, JSON.stringify(sneaky));
    assert.match(((await res.json()) as any).error, /not part of a batch/);
  }
  // And a suggestion must carry the whole of what it proposes, in a form that could be accepted.
  for (const bad of [{ id: 'pr_9', kind: 'preferences', diff: '+ x' }, { id: 'pr_9', kind: 'scope', text: '{"types":["castle"]}', diff: '+ x' },
    { id: 'pr_9', kind: 'vibes', text: 'x', diff: '+ x' }]) {
    assert.equal((await post(env, '/api/ingest', { run: RUN, proposals: [bad] })).status, 400, JSON.stringify(bad));
  }
});

test('the search is his to set: checked, versioned, and read by the run', async () => {
  const { env } = testDb();
  const start = await currentScope(env, OWNER_HUNT);
  assert.deepEqual(start.scope, { types: ['house', 'apartment'], postcodes: ['2000', '2800', '2801'], price_min: null, price_max: 510000, bedrooms_min: null });
  const mine = { types: ['house'], postcodes: ['2801', '2800', '1000'], price_min: 250000, price_max: 450000, bedrooms_min: 3 };
  assert.equal(await saveScope(env, OWNERS, mine, 900, '/settings/search'), 2);
  assert.deepEqual((await currentScope(env, OWNER_HUNT)).scope, { ...mine, postcodes: ['1000', '2800', '2801'] }, 'postcodes in order, each once');
  assert.deepEqual((await hisHunt(env)).search, { version: 2, at: 900, author: 'him', scope: { ...mine, postcodes: ['1000', '2800', '2801'] } });
  for (const bad of [{ ...mine, types: [] }, { ...mine, types: ['castle'] }, { ...mine, postcodes: [] }, { ...mine, postcodes: ['300'] }, { ...mine, postcodes: ['0999'] },
    { ...mine, price_min: 410000, price_max: 175000 }, { ...mine, price_max: -1 }, { ...mine, bedrooms_min: 2.5 }, { ...mine, garden: true }]) {
    await assert.rejects(saveScope(env, OWNERS, bad as any, 901), /search/, JSON.stringify(bad));
  }
  assert.equal((await currentScope(env, OWNER_HUNT)).version, 2);
});

test('what he did and wrote cannot be replaced either: the same id again is refused, whatever the wording of the insert', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  raw.exec(`INSERT INTO actions (at, kind, property_id, data, asked) VALUES (1, 'note', 'p_a', '{"body":"his words"}', 2)`);
  const id = (raw.prepare('SELECT MAX(id) AS id FROM actions').get() as { id: number }).id;
  const before = JSON.stringify(raw.prepare('SELECT * FROM actions ORDER BY id').all());
  for (const how of ['INSERT OR REPLACE', 'REPLACE', 'INSERT OR IGNORE', 'INSERT']) {
    const sql = `${how} INTO actions (id, at, kind, property_id, data, asked) VALUES (${id}, 2, 'note', 'p_a', '{"body":"not his words"}', 2)`;
    assert.throws(() => raw.exec(sql), /never replaced/, how);
  }
  assert.equal(JSON.stringify(raw.prepare('SELECT * FROM actions ORDER BY id').all()), before);
  for (const [table, column, value] of [['preferences', 'text', `'not his words'`], ['scopes', 'json', `'{}'`]] as const) {
    const was = JSON.stringify(raw.prepare(`SELECT * FROM ${table} ORDER BY version`).all());
    assert.throws(() => raw.exec(`INSERT OR REPLACE INTO ${table} (version, at, author, ${column}) VALUES (1, 2, 'him', ${value})`), /never replaced/, table);
    assert.equal(JSON.stringify(raw.prepare(`SELECT * FROM ${table} ORDER BY version`).all()), was);
  }
  // A new row, which names no id, is stored as before.
  raw.exec(`INSERT INTO actions (at, kind, property_id, data, asked) VALUES (3, 'note', 'p_a', '{"body":"more"}', 2)`);
  assert.equal((raw.prepare('SELECT MAX(id) AS id FROM actions').get() as { id: number }).id, id + 1);
});

test('versions stay as they were written', () => {
  const { raw } = testDb();
  assert.throws(() => raw.exec(`UPDATE preferences SET text = 'tidied'`), /never changed/);
  assert.throws(() => raw.exec(`DELETE FROM preferences`), /never deleted/);
  const last = (raw.prepare('SELECT MAX(version) AS v FROM preferences').get() as any).v;
  assert.throws(() => raw.exec(`INSERT INTO preferences (version, at, author, text) VALUES (${last}, 1, 'him', 'again')`), /never replaced/);
  assert.throws(() => raw.exec(`INSERT INTO preferences (at, author, text) VALUES (1, 'someone', 'x')`), /CHECK/);
  assert.ok(raw.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'preferences_hunt'`).get(), 'its index');
});
