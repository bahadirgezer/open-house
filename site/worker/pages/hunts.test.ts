// The owner's page of house hunts and people: making a hunt, adding someone, taking them out of a hunt or off the site, an address changed, a sign-out. Only the
// owner finds it; each write that lets someone in asks for the owner's password; a refusal changes
// nothing and says why, in words; adding someone sends nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { addMember } from '../admin.ts';
import { add } from '../lib/hunts-fixture.ts';
import { signPersonSession } from '../lib/session.ts';
import { browse, get, seedHunt, seedPerson, session, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { currentPreferences, currentScope } from '../store.ts';
import { COOKIE } from '../auth.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
const PW = 'pw';   // the tests' SITE_PASSWORD (lib/testdb.ts)
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** Mom and Dad, in Mom & Dad's hunt for themselves; the owner in his own. */
function world(): Made {
  const made = testDb();
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 1]] });
  return made;
}

/** A request from `person`, from the network `ip`: a POST of `fields` when given. */
async function as(env: Env, person: string, path: string, fields?: Record<string, string>, ip = '203.0.113.7', cookie?: string): Promise<Response> {
  const headers = { cookie: cookie ?? await session(env, person), 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': ip };
  return browse(env, path, fields ? { method: 'POST', redirect: 'manual', headers, body: new URLSearchParams(fields) } : { redirect: 'manual', headers });
}
const page = async (env: Env, person = OWNER) => (await as(env, person, '/hunts')).text();
const rows = (raw: DatabaseSync, sql: string, ...args: string[]) => raw.prepare(sql).all(...args).map((r) => ({ ...r }));
/** Every row the page writes, to compare before and after. */
const all = (raw: DatabaseSync) => ({
  people: rows(raw, `SELECT * FROM people ORDER BY id`), hunts: rows(raw, `SELECT * FROM hunts ORDER BY id`), members: rows(raw, `SELECT * FROM members ORDER BY hunt_id, person_id`),
});
/** A sign-in of `person` made a minute ago: what a device of theirs holds. */
const oldCookie = async (env: Env, person: string) => `${COOKIE}=${await signPersonSession(env.SESSION_SECRET, { person, signedInAt: Date.now() - 60_000, renewedAt: Date.now() - 60_000 })}`;
/** Whether a sign-in still works: its next request is answered, not sent to sign in. */
async function signedIn(env: Env, cookie: string): Promise<boolean> {
  const res = await browse(env, '/settings', { redirect: 'manual', headers: { cookie } });
  if (res.status === 200) return true;
  assert.ok(res.status === 303 && (res.headers.get('location') ?? '').startsWith('/login/'), `${res.status} ${res.headers.get('location')}`);
  return false;
}

test('nobody but the owner sees /hunts', async () => {
  const { env, raw } = world();
  const before = all(raw);
  const res = await as(env, MOM, '/hunts');
  assert.equal(res.status, 404);
  assert.match(await res.text(), /<h1>Not found<\/h1>/);
  for (const what of ['make', 'add', 'leave', 'email', 'sign-out', 'remove']) {
    const res = await as(env, MOM, '/hunts', { do: what, hunt: MOMS, member: DAD, name: 'Lisa', email: 'lisa@example.com', role: 'help', pushes: 'on', password: PW });
    assert.equal(res.status, 404, what);
    assert.match(await res.text(), /<h1>Not found<\/h1>/, what);
  }
  assert.deepEqual(all(raw), before, 'nothing changes');
});

test('the owner makes a hunt, helping', async () => {
  const { env, raw } = testDb();
  const res = await as(env, OWNER, '/hunts', { do: 'make', name: 'Mom & Dad', role: 'help', password: PW });
  assert.equal(res.status, 303, await res.clone().text());
  const [h] = rows(raw, `SELECT id, name, made_by, stations, budget_share FROM hunts WHERE id <> ?`, OWNER_HUNT) as Array<{ id: string; name: string; made_by: string; stations: string; budget_share: number }>;
  assert.match(h!.id, /^h_[a-z0-9]{10}$/);
  assert.equal(res.headers.get('location'), `/hunts#${h!.id}`);
  assert.deepEqual([h!.name, h!.made_by, JSON.parse(h!.stations), h!.budget_share], ['Mom & Dad', OWNER, [], 0], 'share 0 and no stations: its catch-up only');
  assert.deepEqual(rows(raw, `SELECT person_id, for_them, pushes_on FROM members WHERE hunt_id = ?`, h!.id), [{ person_id: OWNER, for_them: 0, pushes_on: 1 }]);
  assert.deepEqual([(await currentPreferences(env, h!.id)).version, (await currentScope(env, h!.id)).version], [0, 0], 'no guidance and no search yet');
  assert.deepEqual(rows(raw, `SELECT hunt_id FROM hunt_versions WHERE hunt_id = ?`, h!.id), [{ hunt_id: h!.id }]);
  // A hunt of the same name is another hunt: the id is never made from the name.
  assert.equal((await as(env, OWNER, '/hunts', { do: 'make', name: 'Mom & Dad', role: 'for-me', password: PW })).status, 303);
  assert.equal((await as(env, OWNER, '/hunts', { do: 'make', name: 'Lisa', role: 'out', password: PW })).status, 303);
  const made = rows(raw, `SELECT h.id, h.name, m.for_them FROM hunts h LEFT JOIN members m ON m.hunt_id = h.id AND m.person_id = '${OWNER}' WHERE h.id <> ? ORDER BY h.made_at, h.id`, OWNER_HUNT) as Array<{ id: string; name: string; for_them: number | null }>;
  assert.equal(new Set(made.map((m) => m.id)).size, 3);
  assert.deepEqual(made.map((m) => [m.name, m.for_them]).sort(), [['Lisa', null], ['Mom & Dad', 0], ['Mom & Dad', 1]], 'helping, for him, and not in it');
});

test('adding someone starts on For them in a hunt made for others, and on Helping in a hunt for the owner', async () => {
  // Left as they came, the choices once made the people a hunt is for its helpers, so Mom & Dad's hunt spoke to
  // Mom of "Mom & Dad’s judge".
  const { env, raw } = testDb();
  for (const [name, role] of [['Mom & Dad', 'help'], ['Lisa', 'out'], ['Mine', 'for-me']]) {
    assert.equal((await as(env, OWNER, '/hunts', { do: 'make', name: name!, role: role!, password: PW })).status, 303);
  }
  const html = await page(env);
  const id = Object.fromEntries((rows(raw, `SELECT name, id FROM hunts`) as Array<{ name: string; id: string }>).map((r) => [r.name, r.id]));
  const starts = (hunt: string) => {
    const section = new RegExp(`<section class="group" id="${hunt}">[\\s\\S]*?</section>`).exec(html)![0];
    return [...section.matchAll(/<input type="radio" name="role" value="(\w+)" checked>/g)].map((m) => m[1]);
  };
  assert.deepEqual(starts(id['Mom & Dad']!), ['them'], 'a hunt the owner helps with is for the people added to it');
  assert.deepEqual(starts(id.Lisa!), ['them'], 'and so is one the owner is not in');
  assert.deepEqual(starts(id.Mine!), ['help'], 'whoever is added to a hunt for the owner helps');
  assert.deepEqual(starts(OWNER_HUNT), ['help'], 'the owner’s own hunt too');
});

test('a ninth hunt is refused', async () => {
  const { env, raw } = testDb();
  for (let i = 1; i < 8; i++) assert.equal((await as(env, OWNER, '/hunts', { do: 'make', name: `Hunt ${i}`, role: 'help', password: PW })).status, 303);
  const res = await as(env, OWNER, '/hunts', { do: 'make', name: 'Hunt 9', role: 'help', password: PW });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /At most 8 house hunts for now\./);
  assert.equal(rows(raw, `SELECT id FROM hunts`).length, 8);
});

test('adding someone makes the person and the membership, and sends nothing', async (t) => {
  const { env, raw } = testDb();
  Object.assign(env, { ZOHO_CLIENT_ID: 'c', ZOHO_CLIENT_SECRET: 's', ZOHO_REFRESH_TOKEN: 'r', ZOHO_ACCOUNT_ID: '1' });   // mail set up, as it will be
  const reached: string[] = [];
  const before = globalThis.fetch;
  globalThis.fetch = (async (url: unknown) => { reached.push(String(url)); return new Response(null, { status: 500 }); }) as typeof fetch;
  t.after(() => { globalThis.fetch = before; });
  const res = await as(env, OWNER, '/hunts', { do: 'add', hunt: OWNER_HUNT, email: ' Mom@Example.com ', name: '  Mom ', role: 'help', pushes: 'on', password: PW });
  assert.equal(res.status, 303, await res.clone().text());
  assert.equal(res.headers.get('location'), `/hunts#${OWNER_HUNT}`);
  const [mom] = rows(raw, `SELECT id, email, name, owner, welcomed_at, removed_at FROM people WHERE email = 'mom@example.com'`) as Array<Record<string, unknown>>;
  assert.match(String(mom!.id), /^u_[a-z0-9]{10}$/);
  assert.deepEqual([mom!.name, mom!.owner, mom!.welcomed_at, mom!.removed_at], ['Mom', 0, null, null], 'not welcomed yet');
  assert.deepEqual(rows(raw, `SELECT hunt_id, for_them, pushes_on, added_by, removed_at FROM members WHERE person_id = ?`, String(mom!.id)),
    [{ hunt_id: OWNER_HUNT, for_them: 0, pushes_on: 1, added_by: OWNER, removed_at: null }]);
  assert.deepEqual(reached, [], 'no mail, and nothing else sent');
  // For them, and no pushes.
  assert.equal((await as(env, OWNER, '/hunts', { do: 'add', hunt: OWNER_HUNT, email: 'dad@example.com', name: 'Dad', role: 'them', password: PW })).status, 303);
  assert.deepEqual(rows(raw, `SELECT m.for_them, m.pushes_on FROM members m JOIN people p ON p.id = m.person_id WHERE p.email = 'dad@example.com'`), [{ for_them: 1, pushes_on: 0 }]);
});

test('an address someone holds adds them only under their own name, and renames nobody', async () => {
  const { env, raw } = world();
  const res = await as(env, OWNER, '/hunts', { do: 'add', hunt: OWNER_HUNT, email: 'mom@example.com', name: 'Mother', role: 'help', pushes: 'on', password: PW });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /That address is Mom’s\./);
  assert.deepEqual(rows(raw, `SELECT name FROM people WHERE id = ?`, MOM), [{ name: 'Mom' }]);
  assert.deepEqual(rows(raw, `SELECT hunt_id FROM members WHERE person_id = ? ORDER BY hunt_id`, MOM), [{ hunt_id: MOMS }]);
  assert.equal((await as(env, OWNER, '/hunts', { do: 'add', hunt: OWNER_HUNT, email: 'MOM@example.com', name: 'Mom', role: 'help', pushes: 'on', password: PW })).status, 303);
  assert.deepEqual(rows(raw, `SELECT hunt_id FROM members WHERE person_id = ? ORDER BY hunt_id`, MOM), [{ hunt_id: MOMS }, { hunt_id: OWNER_HUNT }], 'the same person, in both');
  assert.equal(rows(raw, `SELECT id FROM people`).length, 3, 'nobody new');
});

test('someone with no live membership, added again, has to sign in again', async () => {
  const { env, raw } = world();
  // Out of her last hunt.
  const hers = await oldCookie(env, MOM);
  assert.equal(await signedIn(env, hers), true);
  assert.equal((await as(env, OWNER, '/hunts', { do: 'leave', hunt: MOMS, member: MOM })).status, 303);
  assert.equal(await signedIn(env, hers), false, 'out of her last hunt: signed out');
  assert.equal((await as(env, OWNER, '/hunts', { do: 'add', hunt: MOMS, email: 'mom@example.com', name: 'Mom', role: 'them', pushes: 'on', password: PW })).status, 303);
  assert.equal(await signedIn(env, hers), false, 'back in, her old sign-in still refused');
  assert.equal(await signedIn(env, await session(env, MOM)), true, 'a new one works');
  assert.deepEqual(rows(raw, `SELECT for_them, removed_at FROM members WHERE hunt_id = ? AND person_id = ?`, MOMS, MOM), [{ for_them: 1, removed_at: null }]);
  // Removed from the site.
  const his = await oldCookie(env, DAD);
  assert.equal((await as(env, OWNER, '/hunts', { do: 'remove', member: DAD })).status, 303);
  assert.equal((await as(env, OWNER, '/hunts', { do: 'add', hunt: OWNER_HUNT, email: 'dad@example.com', name: 'Dad', role: 'help', pushes: 'on', password: PW })).status, 303);
  assert.deepEqual(rows(raw, `SELECT removed_at FROM people WHERE id = ?`, DAD), [{ removed_at: null }], 'he comes back, the same person');
  assert.equal(await signedIn(env, his), false, 'his old sign-in refused');
  assert.deepEqual(rows(raw, `SELECT hunt_id, removed_at IS NULL AS live FROM members WHERE person_id = ? ORDER BY hunt_id`, DAD),
    [{ hunt_id: MOMS, live: 0 }, { hunt_id: OWNER_HUNT, live: 1 }], 'in the hunt he was added to, and that one alone');
});

test('someone already in the hunt is refused, in words', async () => {
  const { env, raw } = world();
  const before = all(raw);
  const res = await as(env, OWNER, '/hunts', { do: 'add', hunt: MOMS, email: 'mom@example.com', name: 'Mom', role: 'them', pushes: 'on', password: PW });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Mom is in this house hunt already\./);
  assert.deepEqual(all(raw), before);
});

test('a hunt of one with answers says how many homes will be judged again', async () => {
  const { env, raw } = world();
  for (const id of ['p_1', 'p_2', 'p_3']) raw.exec(`INSERT INTO properties (id, postcode, first_seen, last_seen) VALUES ('${id}', '2800', 1, 1)`);
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_1', 1, 1), ('p_1', 2, -1), ('p_2', 3, 1), ('p_3', 4, 1)`);
  raw.exec(`UPDATE reactions SET undone_at = 5, undone_by = 'take-back' WHERE property_id = 'p_3'`);
  raw.exec(`INSERT INTO reactions (property_id, at, thumb, hunt_id, person_id) VALUES ('p_1', 6, 1, '${MOMS}', '${MOM}')`);
  const html = await page(env);
  const his = html.split(`id="${OWNER_HUNT}"`)[1]!.split('</section>')[0]!;
  assert.match(his, /With a second person in it, the judges read who gave each answer, so its 2 answered homes will be judged again\./);
  const theirs = html.split(`id="${MOMS}"`)[1]!.split('</section>')[0]!;
  assert.doesNotMatch(theirs, /judged again/, 'two people in it already');
});

test('removing someone from their only hunt signs them out at once', async () => {
  const { env, raw } = world();
  const hers = await oldCookie(env, MOM);
  const res = await as(env, OWNER, '/hunts', { do: 'leave', hunt: MOMS, member: MOM });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/hunts#${MOMS}`);
  assert.notEqual((rows(raw, `SELECT removed_at FROM members WHERE hunt_id = ? AND person_id = ?`, MOMS, MOM)[0] as { removed_at: number | null }).removed_at, null);
  const next = await browse(env, '/', { redirect: 'manual', headers: { cookie: hers } });
  assert.equal(next.status, 303);
  assert.match(next.headers.get('location') ?? '', /^\/login\//);
});

test('removing someone from the site ends every membership', async () => {
  const { env, raw } = world();
  seedHunt(raw, { id: 'h_lisa000000', name: 'Lisa', members: [[DAD, false, 2]] });
  const res = await as(env, OWNER, '/hunts', { do: 'remove', member: DAD });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/hunts#${DAD}`);
  assert.deepEqual(rows(raw, `SELECT removed_at IS NOT NULL AS removed, email FROM people WHERE id = ?`, DAD), [{ removed: 1, email: 'dad@example.com' }], 'his address stays');
  assert.deepEqual(rows(raw, `SELECT hunt_id, removed_at IS NOT NULL AS removed FROM members WHERE person_id = ? ORDER BY hunt_id`, DAD),
    [{ hunt_id: 'h_lisa000000', removed: 1 }, { hunt_id: MOMS, removed: 1 }]);
  const hunts = (await (await get(env, '/api/state?kind=hunts')).json() as { rows: Array<{ id: string; members: Array<{ id: string; removed: boolean }> }> }).rows;
  assert.deepEqual(hunts.find((h) => h.id === MOMS)!.members.map((m) => [m.id, m.removed]), [[DAD, true], [MOM, false]], 'kind=hunts lists him removed');
});

test('changing someone else\'s address signs them out everywhere', async () => {
  const { env, raw } = world();
  const hers = await oldCookie(env, MOM);
  const res = await as(env, OWNER, '/hunts', { do: 'email', member: MOM, email: 'Mama@Example.com', password: PW });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/hunts#${MOM}`);
  assert.deepEqual(rows(raw, `SELECT email FROM people WHERE id = ?`, MOM), [{ email: 'mama@example.com' }]);
  assert.equal(await signedIn(env, hers), false);
  // His own address, here: he stays signed in.
  const mine = await oldCookie(env, OWNER);
  assert.equal((await as(env, OWNER, '/hunts', { do: 'email', member: OWNER, email: 'me@example.com', password: PW }, undefined, mine)).status, 303);
  assert.equal(await signedIn(env, mine), true);
  // An address someone else holds is refused.
  const taken = await as(env, OWNER, '/hunts', { do: 'email', member: MOM, email: 'dad@example.com', password: PW });
  assert.equal(taken.status, 400);
  assert.match(await taken.text(), /That address is taken or isn’t an address\./);
});

test('the owner stays in their own hunt, and on the site', async () => {
  const { env, raw } = world();
  const before = all(raw);
  const leave = await as(env, OWNER, '/hunts', { do: 'leave', hunt: OWNER_HUNT, member: OWNER });
  assert.equal(leave.status, 400);
  assert.match(await leave.text(), /You stay in your own house hunt\./);
  const remove = await as(env, OWNER, '/hunts', { do: 'remove', member: OWNER });
  assert.equal(remove.status, 400);
  assert.match(await remove.text(), /You can’t remove yourself\./);
  assert.deepEqual(all(raw), before);
  const mine = (await page(env)).split(`id="${OWNER}"`)[1]!.split('</section>')[0]!;
  assert.match(mine, /Sign out Lena everywhere/);
  assert.doesNotMatch(mine, /from the site/, 'no Remove on his own row');
});

test('a bad name, a bad address and a wrong password each change nothing, and say why', async () => {
  const { env, raw } = world();
  const before = all(raw);
  const bad = await as(env, OWNER, '/hunts', { do: 'make', name: 'Mom $(id)', role: 'help', password: PW });
  assert.equal(bad.status, 400);
  const badHtml = await bad.text();
  assert.match(badHtml, /Only letters, digits, spaces and &amp; &#39; \. , - may be in a name\./);
  assert.match(badHtml, /value="Mom \$\(id\)"/, 'what was typed stays');
  const address = await as(env, OWNER, '/hunts', { do: 'add', hunt: MOMS, email: 'not an address', name: 'Lisa', role: 'help', pushes: 'on', password: PW });
  assert.equal(address.status, 400);
  assert.match(await address.text(), /That isn’t an email address\./);
  for (const fields of [{ do: 'make', name: 'Lisa', role: 'help' }, { do: 'add', hunt: MOMS, email: 'lisa@example.com', name: 'Lisa', role: 'help', pushes: 'on' },
    { do: 'email', member: MOM, email: 'mama@example.com' }]) {
    const res = await as(env, OWNER, '/hunts', { ...fields, password: 'not it' });
    assert.equal(res.status, 400, fields.do);
    const html = await res.text();
    assert.match(html, /That password isn’t right\./, fields.do);
    assert.doesNotMatch(html, /value="not it"/, 'the password is never drawn back');
  }
  assert.deepEqual(all(raw), before, 'nothing changed');
});

test('wrong passwords count per owner too', async () => {
  const { env, raw } = world();
  const make = (password: string, ip: string) => as(env, OWNER, '/hunts', { do: 'make', name: 'Lisa', role: 'help', password }, ip);
  for (let i = 0; i < 15; i++) {
    assert.equal((await make('not it', '198.51.100.1')).status, 400);
    assert.equal((await make('not it', '198.51.100.2')).status, 400);
  }
  const res = await make(PW, '198.51.100.3');   // the right one, from a third network
  assert.equal(res.status, 400);
  assert.match(await res.text(), /Too many wrong passwords\. Try again in an hour\./);
  assert.deepEqual(rows(raw, `SELECT id FROM hunts WHERE name = 'Lisa'`), [], 'nothing made');
});

test('an error in a write names no address and no name', async () => {
  const { env, raw } = world();
  // A write that fails in the database's own words, which name them: the error carries neither.
  raw.exec(`CREATE TEMP TRIGGER boom BEFORE INSERT ON members BEGIN SELECT RAISE(ABORT, 'zed@example.com Zed'); END`);
  await assert.rejects(addMember(env, OWNER, MOMS, { email: 'zed@example.com', name: 'Zed', forThem: false, pushes: true }, Date.now()), (err: Error) => {
    const said = `${err.message} ${err.stack ?? ''} ${JSON.stringify(err)}`;
    assert.ok(!said.includes('zed@example.com') && !said.includes('Zed'), said);
    return true;
  });
});

test('an address taken between the look and the write is refused in words; the same add sent twice adds once', async () => {
  const made = world();
  const { env, raw } = made;
  made.between(/INSERT INTO members/, async () => { raw.exec(`INSERT INTO people (id, email, name, owner, created) VALUES ('u_zed0000000', 'zed@example.com', 'Zedekiah', 0, 1)`); });
  assert.equal(await addMember(env, OWNER, MOMS, { email: 'zed@example.com', name: 'Zed', forThem: false, pushes: true }, Date.now()), 'That address is Zedekiah’s.');
  // A double tap: two adds of a new address at the same moment, each looking before either writes.
  const lisa = { email: 'lisa@example.com', name: 'Lisa', forThem: false, pushes: true };
  assert.deepEqual(await Promise.all([addMember(env, OWNER, MOMS, lisa, Date.now()), addMember(env, OWNER, MOMS, lisa, Date.now())]), ['added', 'added']);
  assert.equal(rows(raw, `SELECT id FROM people WHERE email = 'lisa@example.com'`).length, 1, 'one person');
  assert.equal(rows(raw, `SELECT m.hunt_id FROM members m JOIN people p ON p.id = m.person_id WHERE p.email = 'lisa@example.com'`).length, 1, 'one membership');
});

test('someone taken out of their last hunt, or off the site, while being added elsewhere has to sign in again', async () => {
  for (const takenOut of [`UPDATE members SET removed_at = 1 WHERE person_id = '${MOM}'`,
    `UPDATE people SET removed_at = 1 WHERE id = '${MOM}'; UPDATE members SET removed_at = 1 WHERE person_id = '${MOM}'`]) {
    const made = world();
    const { env, raw } = made;
    const hers = await oldCookie(env, MOM);
    // The look finds her in Mom & Dad's; the owner's other tab takes her out before the write lands.
    made.between(/INSERT INTO members/, async () => { raw.exec(takenOut); });
    assert.equal(await addMember(env, OWNER, OWNER_HUNT, { email: 'mom@example.com', name: 'Mom', forThem: false, pushes: true }, Date.now()), 'added');
    assert.deepEqual(rows(raw, `SELECT removed_at FROM people WHERE id = ?`, MOM), [{ removed_at: null }], `${takenOut}: on the site, in his hunt`);
    assert.equal(await signedIn(env, hers), false, `${takenOut}: her sign-in from before is refused`);
  }
});

test('a write the page does not know is refused, whatever it is called', async () => {
  const { env, raw } = world();
  const before = all(raw);
  for (const what of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nothing']) {
    assert.equal((await as(env, OWNER, '/hunts', { do: what, hunt: MOMS, member: MOM })).status, 400, what);
  }
  assert.deepEqual(all(raw), before);
});

test('its choices are tall enough to tap at any text size', async () => {
  assert.match(await page(world().env), /\.choices label,\.entry \.check\{[^}]*min-height:2\.75rem/);
});

test('every name and address is escaped', async () => {
  const { env, raw } = world();
  raw.exec(`INSERT INTO people (id, email, name, owner, created) VALUES ('u_bold000000', '<b>@example.com', '<b>Bo</b>', 0, 1)`);
  raw.exec(`INSERT INTO hunts (id, name, made_by, made_at) VALUES ('h_bold000000', '<b>B</b>', '${OWNER}', 2)`);
  raw.exec(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES ('h_bold000000', 'u_bold000000', 1, '${OWNER}', 2)`);
  const html = await page(env);
  assert.ok(!html.includes('<b>'), 'no markup from a name or an address');
  assert.match(html, /&lt;b&gt;Bo&lt;\/b&gt;/);
  assert.match(html, /&lt;b&gt;@example\.com/);
  assert.match(html, /&lt;b&gt;B&lt;\/b&gt;/);
});

test('Settings links to it for the owner alone', async () => {
  const { env } = world();
  const his = await (await as(env, OWNER, '/settings')).text();
  assert.match(his, /<a class="item" href="\/hunts"><span class="txt">House hunts and people<small>2 house hunts, 3 people<\/small>/);
  assert.doesNotMatch(await (await as(env, MOM, '/settings')).text(), /href="\/hunts"/);
  // His own address asks for his password there too.
  assert.match(his, /<form class="entry" method="post" action="\/settings\/email">[\s\S]*?Your password, to change your email[\s\S]*?<\/form>/);
});

test('each hunt says its places, and opens its search', async () => {
  const made = world();
  const { seedPlaces } = await import('../lib/testdb.ts');
  const { SCHOOL, STATION4 } = await import('../lib/places-fixture.ts');
  await seedPlaces(made.env, MOMS, [SCHOOL, STATION4]);
  const html = await page(made.env);
  assert.match(html, new RegExp(`<small>Made [^.<]+\\. Near Station within 5 km, then Centre\\.</small><a class="link" href="/search\\?hunt=${OWNER_HUNT}">Its search ›</a>`));
  assert.match(html, new RegExp(`<small>Made [^.<]+\\. Near School within 3 km, then Station within 4 km\\.</small><a class="link" href="/search\\?hunt=${MOMS}">Its search ›</a>`));
});

test('beside each hunt, how the runs judge it: its first sweep while none of its homes is judged, a catch-up after; and one hunt takes what the others leave', async () => {
  const made = world();
  const { seedPlaces } = await import('../lib/testdb.ts');
  const { STATION4 } = await import('../lib/places-fixture.ts');
  const of = (html: string, hunt: string) => { const at = html.indexOf(`id="${hunt}"`); return html.slice(at, html.indexOf('</section>', at)); };
  let html = of(await page(made.env), MOMS);
  assert.doesNotMatch(html, /house start/, 'no place yet: nothing to arm');
  await seedPlaces(made.env, MOMS, [STATION4]);
  html = of(await page(made.env), MOMS);
  assert.match(html, /<details open><summary>The first sweep<\/summary>/);
  assert.deepEqual([...html.matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1]),
    [`house start --collect --hunt ${MOMS} --budget 0 --finals 0 --max-details 1000`, `house start --hunt ${MOMS} --budget 300 --finals 60`]);
  assert.match(html, /name="share"/);
  const his = of(await page(made.env), OWNER_HUNT);
  assert.match(his, /% of each run: what the others leave\./);
  assert.doesNotMatch(his, /name="share"/);
  // A page drawn while it was the only hunt still has that field: nothing of it is saved.
  const late = await browse(made.env, '/hunts', { method: 'POST', redirect: 'manual', headers: { cookie: await session(made.env, OWNER), 'sec-fetch-site': 'same-origin' },
    body: new URLSearchParams({ do: 'numbers', hunt: OWNER_HUNT, price_centre: '310000', price_per_km: '20000', share: '40' }) });
  assert.equal(late.status, 400);
  assert.match(await late.text(), /This hunt takes what the others leave now: open the page again\./);
  assert.equal(made.raw.prepare('SELECT price_centre AS n FROM hunts WHERE id = ?').get(OWNER_HUNT)!.n, 320000);
  add(made.raw, 'properties', { id: 'p_1', postcode: '2800', status: 'for_sale', first_seen: 1, last_seen: 1 });
  made.raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_n', 'normal', 1, 1, 'done')`).run();
  made.raw.prepare(`INSERT INTO inputs (hash, json, at) VALUES ('ih', '{}', 1)`).run();
  add(made.raw, 'verdicts', { id: `p_1:r_n:assess:${MOMS}`, hunt_id: MOMS, property_id: 'p_1', run_id: 'r_n', at: 1, stage: 'assess', tier: 'no', score: 20, why: 'x', input_hash: 'ih', judge_version: 'jv', models: 't' });
  html = of(await page(made.env), MOMS);
  assert.match(html, /<summary>A catch-up run<\/summary>/);
  assert.doesNotMatch(html, /first sweep/);
});
