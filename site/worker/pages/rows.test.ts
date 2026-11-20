// Today's rows: a row's title is the
// street and its number, without the box, which stays on the home's own page; and a long title
// gives way in the street's name, never in the middle of the number. The row is shared: All homes
// too. The judges' sentence is on the home's page only, and a row gives one standout line instead
// (rows-marks.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, testDb } from '../lib/testdb.ts';
import { CSS } from '../lib/style.ts';

const NOW = Date.now();
const DAY = 86_400_000;
type Env = Parameters<typeof browse>[0];
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const rowOf = (page: string, id: string) => new RegExp(`<li class="row[^"]*"><a href="/(?:all)?\\?p=${id}"[\\s\\S]*?</li>`).exec(page)?.[0] ?? '';
/** The declarations of one CSS rule, by its exact selector. */
const rule = (selector: string) => {
  const at = CSS.indexOf(`${selector}{`);
  assert.ok(at >= 0, `a rule for ${selector}`);
  return CSS.slice(at + selector.length + 1, CSS.indexOf('}', at));
};

interface Home { street?: string | null; number?: string | null; box?: string | null; why?: string; tier?: string }
function home(raw: DatabaseSync, id: string, o: Home = {}) {
  const seen = NOW - 10 * DAY;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2800', ?, ?, ?, 'apartment', 2, 400000, 95, 'for_sale', ?, ?)`)
    .run(id, o.street === undefined ? 'Teststraat' : o.street, o.number === undefined ? '12' : o.number, o.box ?? null, seen, seen);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, ?, '{"photos":[]}', 'h', 'r', 400000, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, seen, seen);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, 'r_0', ?, 'final', ?, 70, ?, ?, 'jv', 't')`)
    .run(`${id}:r_0:final`, id, seen, o.tier ?? 'opportunity', o.why ?? `why ${id}`, INPUT.hash);
}

const LONG = 'Confirmed: a 3-bed house with a 90 m² garden, 1.9 km by bike to Mechelen station, the roof redone in 2019, EPC B, and a garage for two cars at the back.';

test('a row gives one standout line, never the judges’ sentence: on Today and in All homes', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { why: LONG });
  raw.exec(`UPDATE verdicts SET raw = '{"standout":"Skylights over the stairs"}' WHERE property_id = 'p_a'`);
  for (const path of ['/', '/all']) {
    const row = rowOf(await html(env, path), 'p_a');
    assert.match(row, /<span class="vh">\. <\/span><span class="stand">Skylights over the stairs<\/span>/, `${path}: the standout, a line of its own`);
    assert.ok(!row.includes('Confirmed: a 3-bed house'), `${path}: not the sentence`);
  }
  assert.match(await html(env, '/p/p_a'), /Confirmed: a 3-bed house with a 90 m² garden/, 'the home’s page keeps the sentence');
  const stand = rule('.stand');
  for (const d of ['white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis'])
    assert.ok(stand.split(';').includes(d), `one line, cut by the screen only: ${d}`);
});

test('a row’s title is the street and its number, without the box; the home’s own page keeps the box', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_box', { street: 'Teststraat', number: '12', box: '5.4' });
  for (const path of ['/', '/all']) {
    const row = rowOf(await html(env, path), 'p_box');
    assert.match(row, /<span class="street"><span class="sn" lang="nl">Teststraat<\/span> <span class="hn">12<\/span><\/span>/, `${path}: street, then number`);
    assert.ok(!/bus|5\.4/.test(row.replace(/<img[^>]*>/g, '')), `${path}: no box in the row`);
  }
  const own = await html(env, '/p/p_box');
  assert.match(own, /<h1 lang="nl">Teststraat 12 bus 5\.4<\/h1>/, 'the box on the home’s page');
  assert.match(own, /<title>Teststraat 12 bus 5\.4<\/title>/, 'and in its title');
  assert.match(await html(env, '/?p=p_box'), /<h1 lang="nl">Teststraat 12 bus 5\.4<\/h1>/, 'and where it opens beside Today');
});

test('a long title gives way in the street’s name, never in the number: the number is kept whole', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_long', { street: 'Sint-Modelbergsesteenweg van de Lange Naam', number: '123-125' });
  home(raw, 'p_said', { street: 'Teststraat 12 A3', number: null });         // a portal wrote the number in the street
  home(raw, 'p_named', { street: 'Rue du 3 Mai', number: '7' });              // a number in the street's name is its name
  home(raw, 'p_none', { street: null, number: null });                         // no street: its place, as before
  home(raw, 'p_name', { street: 'Testlaan', number: null });                   // a street without a number
  const page = await html(env, '/');
  assert.match(rowOf(page, 'p_long'), /<span class="street"><span class="sn" lang="nl">Sint-Modelbergsesteenweg van de Lange Naam<\/span> <span class="hn">123-125<\/span><\/span>/);
  assert.match(rowOf(page, 'p_said'), /<span class="street"><span class="sn" lang="nl">Teststraat<\/span> <span class="hn">12 A3<\/span><\/span>/);
  assert.match(rowOf(page, 'p_named'), /<span class="street"><span class="sn" lang="nl">Rue du 3 Mai<\/span> <span class="hn">7<\/span><\/span>/);
  assert.match(rowOf(page, 'p_none'), /<span class="street"><span class="sn">2800 Mechelen<\/span><\/span>/, 'a place, not a street: no language of its own');
  assert.match(rowOf(page, 'p_name'), /<span class="street"><span class="sn" lang="nl">Testlaan<\/span><\/span>/);
  // The number does not shrink; the name shrinks, and ends in "…" when it must.
  const street = rule('.top .street').split(';');
  for (const d of ['display:flex', 'min-width:0', 'white-space:nowrap']) assert.ok(street.includes(d), `.top .street ${d}`);
  const name = rule('.top .sn').split(';');
  for (const d of ['min-width:0', 'overflow:hidden', 'text-overflow:ellipsis']) assert.ok(name.includes(d), `.top .sn ${d}`);
  assert.ok(rule('.top .hn').split(';').includes('flex:none'), 'the number never shrinks');
});
