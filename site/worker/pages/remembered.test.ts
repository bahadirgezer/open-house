// All homes remembers the filters he last looked at, in this browser: a cookie the site reads.
// The tab leads to them; a list he cleared is remembered as cleared.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedVerdicts, session, testDb } from '../lib/testdb.ts';

const setup = async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'opportunity', 90, 1000], ['p_d', 'no', 10, 1000]]);
  return { env, cookie: await session(env) };
};
/** The filters cookie a response sets, as [value, attributes], or null when it sets none. */
const remembered = (res: Response): [string, string] | null => {
  const line = res.headers.getSetCookie().find((c) => c.startsWith('house_all='));
  if (!line) return null;
  const [pair, ...rest] = line.split('; ');
  return [decodeURIComponent(pair!.slice('house_all='.length)), rest.join('; ')];
};
const withFilters = (cookie: string, value: string) => `${cookie}; house_all=${encodeURIComponent(value)}`;

test('the filters he looks at are remembered, in this browser only, for a year', async () => {
  const { env, cookie } = await setup();
  const res = await browse(env, '/all?tier=no&sort=price_asc', { headers: { cookie } });
  assert.equal(res.status, 200);
  const [value, attributes] = remembered(res)!;
  assert.equal(value, 'tier=no&sort=price_asc');
  for (const part of ['Path=/all', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=31536000']) assert.ok(attributes.includes(part), `${part} in ${attributes}`);
});

test('the tab leads to the filters he last had', async () => {
  const { env, cookie } = await setup();
  const home = await (await browse(env, '/', { headers: { cookie } })).text();
  assert.ok(home.includes('href="/all?last=1"'), 'the All homes tab asks for the last filters');
  const res = await browse(env, '/all?last=1', { headers: { cookie: withFilters(cookie, 'tier=no&sort=price_asc') } });
  assert.deepEqual([res.status, res.headers.get('location')], [303, '/all?tier=no&sort=price_asc']);
  const fresh = await browse(env, '/all?last=1', { headers: { cookie } });
  assert.deepEqual([fresh.status, fresh.headers.get('location')], [303, '/all'], 'nothing remembered: every home');
});

test('a list he cleared is remembered as cleared', async () => {
  const { env, cookie } = await setup();
  const res = await browse(env, '/all', { headers: { cookie: withFilters(cookie, 'tier=no') } });
  assert.equal(res.status, 200);
  const [value, attributes] = remembered(res)!;
  assert.equal(value, '');
  assert.ok(attributes.includes('Max-Age=0'), 'the cookie is taken away');
  const text = await res.text();
  assert.ok(text.includes('p=p_a"') && text.includes('p=p_d"'), 'and every home is listed');
});

test('which page of the list and which home was open are not part of what is remembered', async () => {
  const { env, cookie } = await setup();
  const res = await browse(env, '/all?tier=no&page=1&p=p_d', { headers: { cookie } });
  assert.equal(remembered(res)![0], 'tier=no');
  const opened = await browse(env, '/all?p=p_a', { headers: { cookie: withFilters(cookie, 'tier=no') } });
  assert.equal(remembered(opened)![0], '', 'a home opened from the whole list: the whole list is what he is looking at');
});

test('a cookie that is not a set of filters is never followed and never shown', async () => {
  const { env, cookie } = await setup();
  for (const bad of ['tier=<script>alert(1)</script>', 'tier=great', 'https://evil.example/', 'x'.repeat(3000), '//evil.example', 'sort=best&next=//evil.example']) {
    const res = await browse(env, '/all?last=1', { headers: { cookie: withFilters(cookie, bad) } });
    assert.equal(res.status, 303, bad.slice(0, 30));
    const to = res.headers.get('location')!;
    assert.ok(to === '/all' || to === '/all?sort=best', `${bad.slice(0, 30)} -> ${to}`);
    assert.ok(!(await res.text()).includes('script'));
  }
  const sixtyOne = Array.from({ length: 61 }, (_, i) => `postcode=${2000 + i}`).join('&');
  const huge = await browse(env, '/all?last=1', { headers: { cookie: withFilters(cookie, `tier=no&${sixtyOne}`) } });
  assert.equal(huge.headers.get('location'), '/all', 'filters, but more of them than a list takes: not followed');
  const repeated = await browse(env, '/all?last=1', { headers: { cookie: withFilters(cookie, `tier=no&${Array(120).fill('postcode=2000').join('&')}`) } });
  assert.equal(repeated.headers.get('location'), '/all?tier=no&postcode=2000', 'the same value many times is that value once, as the site writes it');
  const dropped = await browse(env, '/all?last=1', { headers: { cookie: withFilters(cookie, 'tier=great') } });
  assert.ok(remembered(dropped)![1].includes('Max-Age=0'), 'and it is thrown away');
});

test('the largest set of filters the page can make is still remembered and followed', async () => {
  const { env, cookie } = await setup();
  // Sixty postcodes is the most a list takes, as many as a search holds; with the other filters set too, this is about as
  // long as what he looks at can get.
  const postcodes = Array.from({ length: 60 }, (_, i) => `postcode=${2000 + i}`).join('&');
  const big = `tier=opportunity&tier=maybe&tier=no&type=house&type=apartment&${postcodes}&min_price=150000&max_price=360000&sort=price_asc`;
  const shown = await browse(env, `/all?${big}`, { headers: { cookie } });
  assert.equal(shown.status, 200);
  const line = shown.headers.getSetCookie().find((c) => c.startsWith('house_all='))!;
  assert.ok(line.length < 4000, `a browser keeps a cookie of up to 4096 bytes; this one is ${line.length}`);
  const [value] = remembered(shown)!;
  const back = await browse(env, '/all?last=1', { headers: { cookie: withFilters(cookie, value) } });
  assert.equal(back.headers.get('location'), `/all?${value}`, 'what the site remembered, the site follows');
  assert.equal(remembered(back), null, 'and does not throw away');
  for (const code of ['postcode=2000', 'postcode=2059']) assert.ok(value.includes(code), code);
});

test('counting for the Filters sheet and opening a home in place remember nothing', async () => {
  const { env, cookie } = await setup();
  assert.equal(remembered(await browse(env, '/all/count?tier=no', { headers: { cookie } })), null);
  assert.equal(remembered(await browse(env, '/all?tier=no&p=p_d', { headers: { cookie, 'x-live': '1' } })), null);
  assert.equal(remembered(await browse(env, '/all?tier=great', { headers: { cookie } })), null, 'a refused request remembers nothing');
});

test('without his session nothing is remembered and nothing is followed', async () => {
  const { env } = await setup();
  const res = await browse(env, '/all?last=1', { headers: { cookie: `house_all=${encodeURIComponent('tier=no')}` } });
  assert.ok(res.status === 303 || res.status === 302);
  assert.ok((res.headers.get('location') ?? '').startsWith('/login'), res.headers.get('location') ?? '');
});
