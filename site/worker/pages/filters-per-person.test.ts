// The filters he last looked at are his (pages/all.ts, the cookie house_all; pages/map.ts, the map's own,
// house_map). The cookies name no one, so they are forgotten at Log out and at every sign-in: the All homes and
// Map tabs (?last=1) lead whoever signs in next in the same browser to none of his.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { browse, session, testDb, waited } from '../lib/testdb.ts';
import { twoHunts } from '../lib/hunts-fixture.ts';

type Env = ReturnType<typeof testDb>['env'];
const ZOHO = { ZOHO_CLIENT_ID: 'client-id', ZOHO_CLIENT_SECRET: 'client-secret', ZOHO_REFRESH_TOKEN: 'refresh-token', ZOHO_ACCOUNT_ID: '12345' };

/** A browser's cookies, by name and path, as Set-Cookie leaves them: one is taken away only by its own name and
 *  path, as a browser does, so a clearing sent for another path leaves it be. */
class Jar {
  readonly kept = new Map<string, { name: string; path: string; value: string }>();
  put(name: string, path: string, value: string): void {
    this.kept.set(`${name} ${path}`, { name, path, value });
  }
  take(res: Response): Response {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(';').map((s) => s.trim());
      const at = pair!.indexOf('=');
      const path = attrs.find((a) => /^path=/i.test(a))?.slice(5) ?? '/';
      if (attrs.some((a) => /^max-age=0$/i.test(a))) this.kept.delete(`${pair!.slice(0, at)} ${path}`);
      else this.put(pair!.slice(0, at), path, pair!.slice(at + 1));
    }
    return res;
  }
  /** The Cookie header it sends with `address`: every cookie whose path holds the address's. */
  for(address: string): string {
    const path = address.split(/[?#]/)[0]!;
    return [...this.kept.values()]
      .filter((c) => path === c.path || path.startsWith(c.path.endsWith('/') ? c.path : `${c.path}/`))
      .map((c) => `${c.name}=${c.value}`).join('; ');
  }
  names(): string[] {
    return [...this.kept.values()].map((c) => c.name).sort();
  }
}

/** One request from this browser, its cookies kept as it would keep them. */
const go = async (env: Env, jar: Jar, address: string, init: RequestInit = {}): Promise<Response> =>
  jar.take(await browse(env, address, { ...init, redirect: 'manual', headers: { ...(init.headers as Record<string, string>), cookie: jar.for(address) } }));
/** A form, as this site's own page posts it. */
const form = (fields: Record<string, string>): RequestInit =>
  ({ method: 'POST', body: new URLSearchParams(fields), headers: { 'sec-fetch-site': 'same-origin' } });

/** Zoho, as the Worker reaches it: every mail it took, in `sent`. */
function zoho(t: TestContext): string[] {
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://accounts.zoho.eu/')) return Response.json({ access_token: 'access-token', expires_in: 3600 });
    if (u.startsWith('https://mail.zoho.eu/')) {
      sent.push((JSON.parse(String(init?.body)) as { content: string }).content);
      return Response.json({ status: { code: 200, description: 'success' } });
    }
    throw new Error(`a test reaches nothing else: ${u}`);
  });
  return sent;
}

/** Mom signs in by code in this browser, as she would on his laptop: her address, then the code her mail brings;
 *  where she lands. `next`: where the sign-in was asked from, as the email page's form posts it. */
async function momSignsIn(env: Env, jar: Jar, sent: string[], next?: string): Promise<string | null> {
  await go(env, jar, '/login/', form({ email: 'mom@example.com', ...(next ? { next } : {}) }));
  await waited();
  const code = /Your code: (\d{6})/.exec(sent.at(-1)!)![1]!;
  const done = await go(env, jar, '/login/code', form({ code }));
  assert.equal(done.status, 303, 'signed in');
  return done.headers.get('location');
}

/** The owner's browser, with his filters remembered: All homes' (no homes but the ones ruled out) and the map's
 *  view of them, a home open on it, as its script keeps it. The tabs lead him to both: the jar works as a browser. */
async function ownersBrowser(t: TestContext): Promise<{ env: Env; jar: Jar; sent: string[] }> {
  const { env } = await twoHunts();
  Object.assign(env, ZOHO);
  const sent = zoho(t);
  const jar = new Jar();
  const [name, value] = (await session(env)).split(/=(.*)/s);
  jar.put(name!, '/', value!);
  assert.equal((await go(env, jar, '/all?tier=no')).status, 200);
  jar.put('house_map', '/all/map', encodeURIComponent('tier=no&zoom=14&at=51.03,4.48&tap=p_1'));
  assert.equal((await go(env, jar, '/all?last=1')).headers.get('location'), '/all?tier=no', 'his All homes tab: his filters');
  assert.match((await go(env, jar, '/all/map?last=1')).headers.get('location') ?? '', /^\/all\/map\?tier=no&.*tap=p_1/, 'his Map tab: his view, the home he had open');
  return { env, jar, sent };
}

test('after he logs out, Mom, signed in in his browser, is led by the tabs to none of his filters', async (t) => {
  const { env, jar, sent } = await ownersBrowser(t);
  assert.equal((await go(env, jar, '/logout', form({}))).status, 303);
  assert.deepEqual(jar.names(), [], 'Log out leaves this browser nothing of his: neither filters nor view');
  await momSignsIn(env, jar, sent);
  assert.equal((await go(env, jar, '/all?last=1')).headers.get('location'), '/all', 'her All homes tab: every home');
  assert.equal((await go(env, jar, '/all/map?last=1')).headers.get('location'), '/all/map', 'her Map tab: the map as it starts');
});

test('a sign-in that follows no Log out (his ran out, or he signed out everywhere) forgets his filters too', async (t) => {
  const { env, jar, sent } = await ownersBrowser(t);
  jar.kept.delete('house_session /');   // his sign-in, gone on its own: nothing on this browser said so
  await momSignsIn(env, jar, sent);
  assert.deepEqual(jar.names(), ['house_session'], 'her sign-in leaves only itself');
  assert.equal((await go(env, jar, '/all?last=1')).headers.get('location'), '/all');
  assert.equal((await go(env, jar, '/all/map?last=1')).headers.get('location'), '/all/map');
});

test('the owner\'s password forgets the filters before it too, and hers are hers once she sets them', async (t) => {
  const { env, jar, sent } = await ownersBrowser(t);
  jar.kept.delete('house_session /');
  await momSignsIn(env, jar, sent);
  assert.equal((await go(env, jar, '/all?tier=opportunity')).status, 200);
  assert.equal((await go(env, jar, '/all?last=1')).headers.get('location'), '/all?tier=opportunity', 'her own, remembered for her');
  jar.kept.delete('house_session /');
  assert.equal((await go(env, jar, '/login/password', form({ password: 'pw' }))).status, 303);
  assert.equal((await go(env, jar, '/all?last=1')).headers.get('location'), '/all', 'his tab leads to none of hers');
});

test('the map he left, with no filters on it, is forgotten too: her Map tab leads to the map as it starts', async (t) => {
  const { env, jar, sent } = await ownersBrowser(t);
  assert.equal((await go(env, jar, '/all')).status, 200);   // he cleared his list: the map's own cookie alone is followed
  jar.put('house_map', '/all/map', encodeURIComponent('zoom=14&at=51.03,4.48&tap=p_1'));
  assert.match((await go(env, jar, '/all/map?last=1')).headers.get('location') ?? '', /^\/all\/map\?zoom=14&.*tap=p_1/, 'his Map tab: his view');
  await go(env, jar, '/logout', form({}));
  await momSignsIn(env, jar, sent);
  assert.equal((await go(env, jar, '/all/map?last=1')).headers.get('location'), '/all/map');
});

test('a Back into his list after he logged out signs her in to the list as it starts, on the hunt it named', async (t) => {
  const { env, jar, sent } = await ownersBrowser(t);
  await go(env, jar, '/logout', form({}));
  const back = await go(env, jar, '/all?tier=no');
  assert.equal(back.headers.get('location'), `/login/?next=${encodeURIComponent('/all?tier=no')}`, 'his list, asked for signed out');
  assert.equal(await momSignsIn(env, jar, sent, '/all?tier=no'), '/all', 'not his filters');
  assert.equal((await go(env, jar, '/all?last=1')).headers.get('location'), '/all', 'nor remembered as hers');
  jar.kept.delete('house_session /');
  const map = '/all/map?tier=no&zoom=14&at=51.03,4.48&tap=p_1&c=h_mom0000000';
  assert.equal(await momSignsIn(env, jar, sent, map), '/all/map?c=h_mom0000000', 'his map: neither his filters nor his view');
  assert.equal(await momSignsIn(env, jar, sent, '/p/p_1'), '/p/p_1', 'a home\'s link goes where it went');
});
