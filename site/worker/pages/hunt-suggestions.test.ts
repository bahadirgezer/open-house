// A hunt's suggestions about its guidance and its search are its own: they wait on its Today, in its rail and in its Settings, and open on their own pages
// there. The run writes each for the hunt it names; another hunt's pages never name them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, post, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Env = Parameters<typeof browse>[0];

/** The owner's hunt with a suggestion for its guidance waiting; Mom in a hunt of her own. */
async function seeded() {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'maybe', 60, T0]]);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  const res = await post(made.env, '/api/ingest', { run: { id: 'r_9', kind: 'normal', started: T0, finished: T0 + 1 }, proposals: [
    { id: 'pr_owners', kind: 'preferences', hunt: OWNER_HUNT, base_version: 1, text: 'Ground floor or a lift.', diff: '+ Ground floor or a lift.', rationale: 'OWNERS-WHY' },
  ] });
  assert.equal(res.status, 200, await res.clone().text());
  return made;
}

const as = async (env: Env, person: string, path: string) => browse(env, path, { headers: { cookie: await session(env, person) } });
/** What a page shows: without its styles and its script. */
const shown = (html: string) => html.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '');

test('a suggestion waits on its own hunt\'s Today, rail and Settings, and on no other\'s', async () => {
  const { env } = await seeded();
  const today = await (await as(env, OWNER, '/')).text();
  assert.match(today, /OWNERS-WHY/, 'on the owner\'s Today');
  assert.match(today, /data-tab="guidance">Guidance<small class="sug">1<\/small>/, 'and counted in the owner\'s rail');
  assert.match(await (await as(env, OWNER, '/settings')).text(), /1 suggestion waiting/, 'and in the owner\'s Settings');
  for (const path of ['/', '/settings', '/guidance', '/search']) {
    const page = shown(await (await as(env, MOM, path)).text());
    assert.doesNotMatch(page, /OWNERS-WHY|pr_owners|A suggestion for your|suggestions? waiting|data-tab="guidance">Guidance<small/, path);
  }
  assert.equal((await as(env, MOM, '/guidance/s/pr_owners')).status, 404, 'another hunt\'s suggestion is none');
});
