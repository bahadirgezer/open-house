// A shared hunt's words. A hunt of two or more people says "Not for us", whose answer stands, who reads
// the notes and who wrote each, and who did each thing in the History. Every verdict says whose judge it
// comes from. A hunt of one keeps words of its own, but for whose judge, and for an answer someone else gave, named in any hunt.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT, whoIs } from '../people.ts';
import { latestReaction, propertyView } from '../store.ts';
import { extrasFor, propertyBody } from './property.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
/** T0 in Brussels: what dayMonth() says of an answer given at T0 or a moment after. */
const DAY = '14 Nov';

function addRow(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}

/** p_1, judged 78 in the owner's hunt and in Mom & Dad's; Mom and Dad in theirs for themselves, the owner helping. */
async function shared() {
  const made = testDb();
  const { env, raw } = made;
  await seedVerdicts(env, [['p_1', 'opportunity', 78, T0]]);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  addRow(raw, 'verdicts', { id: 'p_1:r_1:final:moms', hunt_id: MOMS, property_id: 'p_1', run_id: 'r_1', at: T0 + 1, stage: 'final', tier: 'opportunity',
    score: 78, why: 'Near the bakery.', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  return made;
}

const page = async (env: ReturnType<typeof testDb>['env'], person: string) =>
  (await browse(env, '/p/p_1', { headers: { cookie: await session(env, person) } })).text();
const react = (raw: DatabaseSync, person: string, thumb: 1 | -1, at = T0 + 2) =>
  addRow(raw, 'reactions', { hunt_id: MOMS, person_id: person, property_id: 'p_1', verdict_id: 'p_1:r_1:final:moms', at, thumb });
const note = (raw: DatabaseSync, person: string, body: string, at: number) =>
  addRow(raw, 'notes', { hunt_id: MOMS, person_id: person, property_id: 'p_1', at, body });
const act = (raw: DatabaseSync, person: string, at: number, kind: string, data: Record<string, unknown>) =>
  addRow(raw, 'actions', { hunt_id: MOMS, person_id: person, at, kind, property_id: 'p_1', data: JSON.stringify(data), asked: 2, screen: '/p/p_1' });
/** The notes' list items: each one's writer, as it starts, and whether it has its Remove. */
const noteItems = (html: string) => html.split('<div class="nt">')[1]!.split('</ul>')[0]!.split('<li').slice(1);
const historyOf = (html: string) => html.split('<h2>History</h2>')[1]!.split('</ul>')[0]!;

test('a hunt of one keeps its own words, with "from your judge"', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_1', 'opportunity', 78, T0]]);
  addRow(raw, 'reactions', { property_id: 'p_1', at: T0 + 2, thumb: 1 });
  addRow(raw, 'notes', { property_id: 'p_1', at: T0 + 4, body: 'Close to the station' });
  const html = await page(env, OWNER);
  assert.match(html, /<span>78 of 100 from your judge, <time /);
  assert.match(html, /<a class="gd" href="\/guidance">What your judge looks for<svg /);
  assert.match(html, />Not for me<\/button>/);
  assert.doesNotMatch(html, /Not for us/);
  assert.match(html, new RegExp(`Your answer: worth a visit, ${DAY}<`), 'his own answer, in the words of a hunt of one');
  assert.match(html, /<label for="note-p_1">Notes for the judge<\/label>/);
  assert.doesNotMatch(html, /read notes here/);
  assert.match(html, /placeholder="What decided it\? The judge reads this\."/);
  const [mine] = noteItems(html);
  assert.match(mine!, /^>Close to the station <span class="faint">/, 'no name before his note');
  assert.match(mine!, />Remove<\/button>/);
});

test('a shared hunt says "Not for us", whose answer, who reads notes, and who wrote each note', async () => {
  const { env, raw } = await shared();
  react(raw, MOM, 1);
  note(raw, MOM, 'Close to the bakery', T0 + 3);
  note(raw, DAD, 'I can go on Saturday', T0 + 4);
  const html = await page(env, DAD);
  assert.match(html, /<span>78 of 100 from your judge, <time /, 'the hunt is for him, and his only one');
  assert.match(html, /What your judge looks for<svg /);
  assert.match(html, />Not for us<\/button>/);
  assert.doesNotMatch(html, /Not for me/);
  assert.match(html, new RegExp(`<span class="by" id="by-p_1">Mom’s answer: “Worth a visit”, ${DAY}</span>`));
  assert.doesNotMatch(html, />Undo</, 'Undo is only ever your own answer\'s');
  assert.match(html, /<label for="note-p_1">Notes<span class="vh">\. <\/span><span class="rd">Mom, Lena and the judge read notes here\.<\/span><\/label>/);
  assert.match(html, /placeholder="What decided it\?"/);
  const [dads, moms] = noteItems(html);
  assert.match(dads!, /^><b class="who">You:<\/b> I can go on Saturday /);
  assert.match(dads!, />Remove your note<\/button>/);
  assert.match(moms!, /^><b class="who">Mom:<\/b> Close to the bakery /);
  assert.doesNotMatch(moms!, /Remove/, 'only the writer removes a note');
  // His own answer, past its half hour, says whose too.
  react(raw, DAD, -1, T0 + 5);
  assert.match(await page(env, DAD), new RegExp(`<span class="by" id="by-p_1">Your answer: “Not for us”, ${DAY}</span>`));
});

test('the lit answer is described by whose it is', async () => {
  const { env, raw } = await shared();
  react(raw, MOM, 1);
  const html = await page(env, DAD);
  const lit = [...html.matchAll(/<button [^>]*>Worth a visit<\/button>/g)].map((m) => m[0]).filter((b) => b.includes('aria-pressed="true"'));
  assert.ok(lit.length >= 1, 'her answer is lit');
  for (const button of lit) {
    const by = /aria-describedby="([^"]+)"/.exec(button)?.[1];
    assert.ok(by, button);
    assert.match(html, new RegExp(`id="${by}">Mom’s answer: “Worth a visit”, ${DAY}<`));
  }
  assert.doesNotMatch(html.replace(/<button [^>]*>Worth a visit<\/button>/g, ''), /aria-describedby="by-/, 'the lit answer alone points at it');
});

test('a helper reads the hunt\'s name', async () => {
  // Drawn through extrasFor: the owner's pages show their own hunt (people.ts pageHunt).
  const { env } = await shared();
  const who = (await whoIs(env, OWNER))!;
  const now = Date.now();
  const draw = async (hunt: string) => {
    const view = (await propertyView(env, hunt, 'p_1'))!;
    return propertyBody(view, now, { extras: await extrasFor(env, who, hunt, view, now), latest: await latestReaction(env, hunt, 'p_1'), me: OWNER });
  };
  const theirs = await draw(MOMS);
  assert.match(theirs, /<span>78 of 100 from Mom &amp; Dad’s judge, <time /);
  assert.match(theirs, />What Mom &amp; Dad’s judge looks for<svg /);
  assert.match(await draw(OWNER_HUNT), /<span>78 of 100 from your judge, <time /, 'his own hunt is the one for him');
});

test('History names who did what', async () => {
  const { env, raw } = await shared();
  act(raw, MOM, T0 + 2, 'react', { thumb: 1, because: null, reason: null });
  act(raw, OWNER, T0 + 6, 'react', { thumb: -1, because: null, reason: null });
  act(raw, DAD, T0 + 7, 'status', { to: 'visiting', from: 'watching', cause: 'chosen' });
  act(raw, MOM, T0 + 8, 'mark', { category: 'light', value: 1 });
  act(raw, MOM, T0 + 9, 'undo', { how: 'take-back' });
  const history = historyOf(await page(env, DAD));
  assert.match(history, /<li>Mom: worth a visit </);
  assert.match(history, /<li>Lena: not for us </);
  assert.match(history, /<li>You: visiting </);
  assert.match(history, /<li>Mom: light \+ </);
  assert.match(history, /<li>Mom: took their answer back </);
});

test('a removed member\'s answer is named as theirs, in a shared hunt and in a hunt left with one', async () => {
  const { env, raw } = await shared();
  react(raw, MOM, 1);
  act(raw, MOM, T0 + 2, 'react', { thumb: 1, because: null, reason: null });
  raw.exec(`UPDATE members SET removed_at = ${T0 + 3} WHERE hunt_id = '${MOMS}' AND person_id = '${MOM}'`);
  let html = await page(env, DAD);   // Dad and the owner: shared still
  assert.match(html, new RegExp(`Mom’s answer: “Worth a visit”, ${DAY}<`));
  assert.match(html, />Not for us<\/button>/);
  assert.match(html, /<span class="rd">Lena and the judge read notes here\.<\/span>/, 'she reads them no more');
  raw.exec(`UPDATE members SET removed_at = ${T0 + 4} WHERE hunt_id = '${MOMS}' AND person_id = '${OWNER}'`);
  html = await page(env, DAD);   // Dad alone
  assert.match(html, new RegExp(`Mom’s answer: “Worth a visit”, ${DAY}<`), 'named in a hunt of one too');
  assert.match(html, />Not for me<\/button>/);
  assert.match(html, /<label for="note-p_1">Notes for the judge<\/label>/);
  assert.match(historyOf(html), /<li>Mom: worth a visit </);
});

test('every name is escaped', async () => {
  const { env, raw } = await shared();
  raw.exec(`UPDATE people SET name = '<i>Mo</i>' WHERE id = '${MOM}'`);
  raw.exec(`UPDATE hunts SET name = '<i>M</i>' WHERE id = '${MOMS}'`);
  react(raw, MOM, 1);
  note(raw, MOM, 'Hi', T0 + 3);
  act(raw, MOM, T0 + 2, 'react', { thumb: 1, because: null, reason: null });
  const html = await page(env, DAD);
  assert.ok(!html.includes('<i>Mo') && !html.includes('<i>M<'), 'no markup from a name');
  assert.match(html, /&lt;i&gt;Mo&lt;\/i&gt;’s answer: “Worth a visit”/);
  assert.match(html, /<b class="who">&lt;i&gt;Mo&lt;\/i&gt;:<\/b> Hi /);
  assert.match(html, /&lt;i&gt;Mo&lt;\/i&gt;, Lena and the judge read notes here\./);
  assert.match(historyOf(html), /<li>&lt;i&gt;Mo&lt;\/i&gt;: worth a visit </);
  const who = (await whoIs(env, OWNER))!;
  const now = Date.now();
  const view = (await propertyView(env, MOMS, 'p_1'))!;
  const helping = propertyBody(view, now, { extras: await extrasFor(env, who, MOMS, view, now), latest: null, me: OWNER });
  assert.ok(!helping.includes('<i>M<'));
  assert.match(helping, /from &lt;i&gt;M&lt;\/i&gt;’s judge/);
});
