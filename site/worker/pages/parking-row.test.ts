// The Parking row on a home's page and on the map's card: where the judge's
// rows draw four dots, Parking says what is known, a word and a line under it, or the dots of an
// unknown and why it is not known. Never "The judge does not score this yet". Details, lower on the
// page, reads the ads the same way: a garage two ads list is one garage.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, byHand, seedVerdicts, session, testDb } from '../lib/testdb.ts';

type Env = Parameters<typeof browse>[0];
const FIT = Object.fromEntries(['location', 'space', 'light', 'energy', 'condition', 'outdoor', 'price']
  .map((k) => [k, { score: 3, basis: 'facts', note: `${k} note` }]));
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const panel = (page: string) => page.split(/<section[^>]+id="decide-/)[1]!.split('</section>')[0]!;
/** The Parking row of a list of rows: its <li>, whole. */
const parkingRow = (part: string) => /<li class="r[^"]*"><span class="k">Parking<\/span>([\s\S]*?)<\/li>/.exec(part)?.[1] ?? '';

/** p_a judged with all seven sides, its facts as given (none: an older verdict without them), and
 *  its ads' details, one ad each. */
async function home(facts: unknown, ads: Array<Record<string, unknown>> = [{}], judged = true) {
  const t = testDb();
  await seedVerdicts(t.env, [['p_a', 'opportunity', 80, 1000]]);
  const db = byHand(t.env);
  await db.prepare(`UPDATE listings SET data = ?`).bind(JSON.stringify(ads[0] ?? {})).run();
  for (const [i, data] of ads.slice(1).entries()) {
    await db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
                      VALUES (?, 'p_a', 'site-e', ?, ?, ?, 'h', 'r', 400000, ?, ?)`).bind(`site-e:${i}`, String(i), `https://z/${i}`, JSON.stringify(data), 1001 + i, 1001 + i).run();
  }
  await db.prepare(`UPDATE verdicts SET fit = ?, raw = ?`).bind(JSON.stringify(FIT),
    JSON.stringify({ tier: 'opportunity', score: 80, ...(facts === undefined ? {} : { facts }) })).run();
  if (!judged) await db.prepare(`DELETE FROM verdicts`).run();
  return t;
}
const facts = (parking: string, parking_price: number | null = null) => ({ parking, parking_price, tenancy: 'unknown', let_until: null });

test('a garage the judges read as included: the word where the dots go, what the ads list under it', async () => {
  const { env } = await home(facts('included'), [{}, { garage_box: 1 }, { parking_indoor: 1 }]);
  const page = await html(env, '/p/p_a');
  const row = parkingRow(panel(page));
  assert.match(row, /^<span class="val">Included<\/span><span class="n">1 garage<\/span><form class="pm"/);
  assert.ok(!/<circle/.test(row), 'no dots: it is not a score');
  assert.match(row, /aria-label="Parking: bad"[\s\S]*aria-label="Parking: good"/, 'his − and + stay');
  assert.ok(!/does not score this yet/.test(page));
  // Details: three ads list one garage box, as a box and as an indoor place; it is one garage.
  assert.match(page, /<dt>Garage and parking<\/dt><dd>1 garage, in the price<\/dd>/);
});

test('on top of the price: its price as the word, as his list\'s rows say it', async () => {
  const { env } = await home(facts('extra', 30000), [{ parking_indoor: 1 }]);
  assert.match(parkingRow(panel(await html(env, '/p/p_a'))), /^<span class="val">\+ € 30\.000<\/span><span class="n">1 indoor place, on top of the price<\/span>/);
});

test('nothing known: the dots of an unknown, as the other rows draw one, and why', async () => {
  let row = parkingRow(panel(await html(env0(await home(facts('unknown'))), '/p/p_a')));
  assert.match(row, /^<svg[^>]*>(<circle[^>]*class="q"\/>){4}<\/svg><span class="vh">not known\. <\/span><span class="n q">Not in the ad<\/span>/);
  row = parkingRow(panel(await html(env0(await home(undefined)), '/p/p_a')));
  assert.match(row, /<span class="n q">Not in the ad&#39;s details<\/span>/, 'an older verdict: only the details were read');
});

test('details that list no place: None on the row, and in Details', async () => {
  const page = await html(env0(await home(undefined, [{ garage_box: 0, parking_outdoor: 0 }])), '/p/p_a');
  assert.match(parkingRow(panel(page)), /^<span class="val">None of its own<\/span><span class="n">The ad&#39;s details list none<\/span>/);
  assert.match(page, /<dt>Garage and parking<\/dt><dd>None of its own<\/dd>/);
});

test('a home the judge has not seen: Parking still says what the details list, and draws no dots', async () => {
  let p = panel(await html(env0(await home(undefined, [{ garage_box: 1, parking_outdoor: 2 }], false)), '/p/p_a'));
  assert.match(p, /Each side/);
  assert.match(parkingRow(p), /^<span class="val">Yes<\/span><span class="n">1 garage, 2 outdoor places, in the ad&#39;s details<\/span>/);
  assert.match(p, /<li class="r bare"><span class="k">Place<\/span><form/, 'the seven sides stay bare');
  assert.match(p, /<li class="r"><span class="k">Parking<\/span>/, 'Parking is not bare: its line goes under it');
  assert.ok(!/<circle/.test(p), 'no dots on a home not judged');
  p = panel(await html(env0(await home(undefined, [{}], false)), '/p/p_a'));
  assert.match(parkingRow(p), /^<span class="vh">not known\. <\/span><span class="n q">Not in the ad&#39;s details<\/span>/);
});

test('the map\'s card says the same, without his − and +', async () => {
  const { env } = await home(facts('extra', 20000));
  const card = await html(env, '/all/map/home/p_a?n=1');
  const fit = /<ul class="mkr tm-fit">([\s\S]*?)<\/ul>/.exec(card)?.[1] ?? '';
  assert.match(parkingRow(fit), /^<span class="val">\+ € 20\.000<\/span><span class="n">A parking place, on top of the price, inside or outside is not said<\/span>$/);
  assert.ok(!/does not score this yet/.test(card));
});

function env0(t: { env: Env }): Env { return t.env; }
