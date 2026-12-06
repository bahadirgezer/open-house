// A home outside its hunt's search, the one change someone in one hunt sees: Mom
// opens a link to a home above their price. Mom & Dad's search goes up to € 350.000; p_9, in 2800, asks
// € 400.000 and their judge has never looked at it; p_8 asks € 300.000; p_3, € 400.000, their judge called
// an opportunity before the search changed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, HOUR, MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, session, T0, type Made } from '../lib/testdb.ts';
import { OWNER } from '../people.ts';

type Env = Made['env'];
const SEARCH = { types: ['house', 'apartment'], postcodes: ['2800', '2801'], price_min: null, price_max: 350_000, bedrooms_min: null };

/** twoHunts with p_9 and p_8, and, unless `bare`, Mom & Dad's search as Mom saved it. */
async function world(bare = false): Promise<Made> {
  const made = await twoHunts();
  for (const [id, price] of [['p_9', 400_000], ['p_8', 300_000]] as const) {
    add(made.raw, 'properties', { id, postcode: '2800', price, bedrooms: 3, type: 'house', status: 'for_sale', first_seen: T0 - HOUR, last_seen: T0 - HOUR });
  }
  if (!bare) add(made.raw, 'scopes', { at: T0, author: 'him', json: JSON.stringify(SEARCH), hunt_id: MOMS, person_id: MOM });
  return made;
}

async function get(env: Env, person: string, path: string, live = false): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
/** What a page says, its tags taken out. */
const said = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const NOT_JUDGED = /<p class="tierline"><span class="t none">Not judged<\/span><span>Not in your search<\/span><\/p>/;
const WHY = 'This home is above your price, up to € 350.000, so it isn’t on your list and your judge hasn’t looked at it. Your answer counts all the same.';

test('Mom opens a home above their price: not judged, not in your search, and why', async () => {
  const { env } = await world();
  const html = await get(env, MOM, '/p/p_9');
  assert.match(html, NOT_JUDGED, 'where the verdict line would be');
  assert.ok(said(html).includes(WHY), 'the sentence under it');
  assert.doesNotMatch(html, /Not judged yet|The judge has not seen it/, 'not the words for a home the judge will see');
});

test('Mom\'s answer there counts, and the status line says where it stands', async () => {
  const { env, raw } = await world();
  const res = await browse(env, '/p/p_9/react', { method: 'POST', body: new URLSearchParams({ thumb: '1', home: 'p_9', hunt: MOMS }),
    headers: { cookie: await session(env, MOM), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  assert.equal(res.status, 200);
  const reply = await res.text();
  assert.match(reply, /<span class="said"><span>On your shortlist, above your price<\/span>/, 'the receipt ends with the short reason');
  assert.match(reply, /data-say="On your shortlist, above your price\. /, 'and the page\'s script says it so');
  assert.deepEqual(raw.prepare(`SELECT thumb, person_id FROM reactions WHERE property_id = 'p_9' AND hunt_id = ?`).all(MOMS).map((r) => ({ ...r })),
    [{ thumb: 1, person_id: MOM }], 'the answer counts, in Mom & Dad\'s hunt');
});

test('a home judged before the search changed keeps its verdict, with the line', async () => {
  const { env } = await world();
  const html = await get(env, MOM, '/p/p_3');
  assert.match(html, /<p class="tierline"><span class="t opportunity">Opportunity<\/span><span>88 of 100 from your judge, /, 'the verdict, drawn as ever');
  assert.match(html, /<\/p>\n?<p class="out">Not in your search: above your price, up to € 350\.000\.<\/p>/, 'one line under the tier line');
  assert.doesNotMatch(html, /isn’t on your list/);
});

test('a hunt with no search has nothing outside it', async () => {
  const { env } = await world(true);
  const html = await get(env, MOM, '/p/p_9');
  assert.match(html, /<span class="t none">Not judged yet<\/span>/);
  assert.doesNotMatch(html, /Not in your search|above your price|class="out"/);
});

test('a home opened over Today and over All homes says so too', async () => {
  const { env } = await world();
  for (const path of ['/?p=p_9', '/all?p=p_9']) {
    for (const live of [false, true]) {
      const html = await get(env, MOM, path, live);
      assert.match(html, NOT_JUDGED, `${path}${live ? ', as a tap\'s reply' : ''}`);
      assert.ok(said(html).includes(WHY), `${path}${live ? ', as a tap\'s reply' : ''}: the sentence`);
    }
  }
  // From the owner's side, helping in Mom & Dad's: their search, their list, their judge; the owner's answer.
  const theirs = said(await get(env, OWNER, `/?p=p_9&c=${MOMS}`, true));
  assert.ok(theirs.includes('Not in Mom & Dad’s search'), 'the tier line names whose search');
  assert.ok(theirs.includes('This home is above Mom & Dad’s price, up to € 350.000, so it isn’t on Mom & Dad’s list and Mom & Dad’s judge hasn’t looked at it. Your answer counts all the same.'));
});

test('inside the search, the page says nothing of it', async () => {
  const { env } = await world();
  const html = await get(env, MOM, '/p/p_8');
  assert.match(html, /<p class="tierline"><span class="t none">Not judged yet<\/span><\/p><p class="say soft">The judge has not seen it\. Your answer counts all the same\.<\/p>/);
  assert.doesNotMatch(html, /Not in your search|class="out"|isn’t on your list/);
});
