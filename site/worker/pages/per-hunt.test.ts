// Per hunt: the code mail names each hunt someone
// else added the reader to; an open's screen is the page's in its own hunt alone; the taste page teaches the
// hunt its page was drawn for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOM, MOMS, threeHunts, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, session, T0, type Made } from '../lib/testdb.ts';
import { askCode, OWNER, OWNER_HUNT, whoIs } from '../people.ts';
import { siteName } from '../lib/site-address.ts';
import { codeMailText } from '../mail.ts';
import { huntsMarks } from '../store.ts';

type Env = Made['env'];
async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
/** The mail's lines before its code. */
const told = (m: Parameters<typeof codeMailText>[0]) => codeMailText(m).body.split('\nYour code:')[0]!;

test('the code mail names each hunt and who added them to it', async () => {
  // Lisa: in Lisa's own hunt and helping in Mom & Dad's, each added by the owner (lib/hunts-fixture.ts).
  const { env } = await threeHunts();
  const asked = await askCode(env, 'lisa@example.com', 'net:1', T0);
  assert.ok(typeof asked === 'object', String(asked));
  assert.deepEqual(asked.mail.hunts, [{ hunt: 'Lisa', inviter: 'Lena' }, { hunt: 'Mom & Dad', inviter: 'Lena' }], 'theirs first');
  assert.equal(told(asked.mail), `Lena added you to Lisa’s house hunt on ${siteName()}.\nLena added you to Mom & Dad’s house hunt on ${siteName()}.\n`);
  assert.equal(codeMailText(asked.mail).subject, `${asked.mail.code} is your code for ${siteName()}`);
});

test('the mail of someone in one hunt is as before', async () => {
  const { env } = await twoHunts();
  const mom = await askCode(env, 'mom@example.com', 'net:2', T0);
  assert.ok(typeof mom === 'object');
  assert.equal(codeMailText(mom.mail).body, `Lena added you to Mom & Dad’s house hunt on ${siteName()}.\n\nYour code: ${mom.mail.code}\n\n`
    + `It works for 15 minutes. Nobody from ${siteName()} will ever ask you for it.\nIf you didn't ask for a code, ignore this mail.`);
  // The owner added themselves to both of theirs: no lines, as for anyone nobody else added.
  const own = codeMailText({ code: '123456', hunts: [{ hunt: 'Lena&Tom', inviter: null }, { hunt: 'Mom & Dad', inviter: null }] });
  assert.ok(own.body.startsWith('Your code: 123456\n'), own.body);
});

test('the same statements for every address', async () => {
  // Whether anyone holds an address is never told by what is asked, nor by how long it takes.
  const { env } = await threeHunts();
  const asked = async (email: string, network: string) => {
    const said: string[] = [];
    const DB = new Proxy(env.DB, { get: (t, k) => (k === 'prepare' ? (sql: string) => { said.push(sql); return t.prepare(sql); }
      : typeof (t as unknown as Record<PropertyKey, unknown>)[k] === 'function' ? ((t as unknown as Record<PropertyKey, (...a: unknown[]) => unknown>)[k]!).bind(t) : (t as unknown as Record<PropertyKey, unknown>)[k]) });
    const got = await askCode({ ...env, DB }, email, network, T0);
    return { said, got };
  };
  const held = await asked('lisa@example.com', 'net:3');
  const nobody = await asked('nobody@example.com', 'net:4');
  assert.ok(typeof held.got === 'object' && nobody.got === 'quiet');
  assert.deepEqual(held.said, nobody.said);
  assert.match(held.said.at(-1)!, /ORDER BY m\.for_them DESC, m\.joined, m\.hunt_id LIMIT 8$/, 'every hunt of theirs, at most eight');
});

test('an open\'s screen is the page\'s in its own hunt, and page in the others', async () => {
  // A home opened from the owner's Today is read in both their hunts, and "on Today" only in the owner's:
  // in Mom & Dad's Unread it never sits greyed as read there.
  const made = await twoHunts();
  const who = (await whoIs(made.env, OWNER))!;
  await huntsMarks(made.env, who, T0 + 3_600_000, { id: 'p_1', on: 'today', page: OWNER_HUNT });
  const screens = made.raw.prepare(`SELECT hunt_id AS hunt, screen FROM opens WHERE person_id = ? AND property_id = 'p_1' ORDER BY hunt_id`).all(OWNER);
  assert.deepEqual(screens.map((r) => ({ ...r })), [{ hunt: MOMS, screen: 'page' }, { hunt: OWNER_HUNT, screen: 'today' }]);
});

test('the taste page teaches the page\'s hunt', async () => {
  const { env } = await twoHunts();
  // The server: /taste with Mom & Dad's c draws their next home, whatever hunt the request shows.
  const page = await html(env, OWNER, `/taste?c=${MOMS}`);
  assert.match(page, /<main class="main"[^>]* data-hunt="h_mom0000000"/);
  assert.match(page, /<form method="post" action="\/taste\/finish">[\s\S]*?<input type="hidden" name="hunt" value="h_mom0000000">|Nothing left to react to/, 'Done names the hunt');
  // The script: the next home is fetched with the page's hunt (main's data-hunt) for someone in two or more, and a Skip
  // that carries the page's c is taken in place.
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
  assert.match(js, /function next\(href,init,ctl,plain\)\{const M=document\.querySelector\('main'\),H=M&&M\.getAttribute\('data-hunt'\);if\(H&&M\.hasAttribute\('data-several'\)\)try\{const v=new URL\(href,location\.href\);v\.searchParams\.set\('c',H\);href=v\.pathname\+v\.search\}catch\(x\)\{\}/);
  assert.match(js, /Array\.from\(u\.searchParams\.keys\(\)\)\.every\(k=>k==='skip'\|\|k==='c'\)/);
});

test('Teach it Mom & Dad’s taste', async () => {
  const { env } = await twoHunts();
  assert.match(await html(env, OWNER, `/taste?c=${MOMS}`), /<h1 class="title">Teach it Mom &amp; Dad’s taste/);
  assert.match(await html(env, OWNER, `/settings?c=${MOMS}`), /<a class="item" href="\/taste\?c=h_mom0000000"><span class="txt">Teach it Mom &amp; Dad’s taste<small>/, 'and opens their taste page');
  assert.match(await html(env, MOM, '/taste'), /<h1 class="title">Teach it your taste/, 'Mom\'s own hunt: yours');
});
