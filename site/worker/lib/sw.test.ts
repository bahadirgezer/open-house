// Run the service worker (/sw.js) as the browser does, in a
// context of its own, with `self` standing in for the worker's global. It shows every push, also
// one it cannot read, since Safari takes the permission away from a site whose push shows
// nothing; then it sends the receipt and tells an open page. A tap opens the push's page in the app.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { SW } from './sw.ts';

const ORIGIN = 'https://house.example';
type Handler = (event: Record<string, unknown>) => void;

/** A service worker's world: what it showed, posted, said to pages, focused and opened. */
function world(opts: { windows?: number; subscribed?: boolean; receiptFails?: boolean } = {}) {
  const on: Record<string, Handler> = {};
  const shown: Array<{ title: string; options: { body: string; data: { url: string } } }> = [];
  const posted: Array<{ url: string; body: unknown; credentials: unknown }> = [];
  const told: unknown[] = [];
  const did: string[] = [];
  const windows = Array.from({ length: opts.windows ?? 0 }, (_, i) => ({
    focus: async () => { did.push(`focus ${i}`); },
    navigate: async (url: string) => { did.push(`navigate ${i} ${url}`); },
    postMessage: (m: unknown) => { told.push(JSON.parse(JSON.stringify(m))); },   // as a message arrives: copied, out of the worker's own world
  }));
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => { on[type] = fn; },
    skipWaiting: () => { did.push('skipWaiting'); return Promise.resolve(); },
    registration: {
      showNotification: async (title: string, options: { body: string; data: { url: string } }) => { shown.push({ title, options }); },
      pushManager: { getSubscription: async () => (opts.subscribed === false ? null : { endpoint: 'https://web.push.apple.com/me' }) },
    },
    clients: {
      claim: () => { did.push('claim'); return Promise.resolve(); },
      matchAll: async () => windows,
      openWindow: async (url: string) => { did.push(`open ${url}`); },
    },
  };
  const fetch = async (url: string, init: { body: string; credentials: unknown }) => {
    if (opts.receiptFails) throw new Error('offline');
    posted.push({ url, body: JSON.parse(init.body), credentials: init.credentials });
    return { ok: true, status: 204 };
  };
  runInNewContext(SW, { self, fetch, URL, JSON, Promise, console });
  /** Fire an event, and wait for everything it asked to be waited for. */
  const fire = async (type: string, extra: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = [];
    on[type]!({ ...extra, waitUntil: (p: Promise<unknown>) => { waits.push(p); } });
    await Promise.all(waits);
  };
  return { on, shown, posted, told, did, fire };
}

const push = (data: unknown) => ({ data: data === undefined ? null : { json: () => { if (typeof data === 'string') throw new SyntaxError('not JSON'); return data; } } });

test('a push it can read: shown in its own words, its receipt sent, and an open page told', async () => {
  const w = world({ windows: 1 });
  await w.fire('push', push({ id: 's1', title: 'Opportunity: 2 bed in Mechelen', body: '€ 379.000, 2 bedrooms', url: '/p/p_1?via=push' }));
  assert.equal(w.shown.length, 1);
  assert.equal(w.shown[0]!.title, 'Opportunity: 2 bed in Mechelen');
  assert.equal(w.shown[0]!.options.body, '€ 379.000, 2 bedrooms');
  assert.equal(w.shown[0]!.options.data.url, '/p/p_1?via=push');
  assert.deepEqual(w.posted, [{ url: '/notifications/seen', body: { id: 's1', endpoint: 'https://web.push.apple.com/me' }, credentials: 'same-origin' }]);
  assert.deepEqual(w.told, [{ seen: 's1' }]);
});

test('a push it cannot read is shown all the same, and nothing is said to have been seen', async () => {
  for (const data of [undefined, 'garbage', { title: 3 }, { id: 'x', title: 'no body' }, null]) {
    const w = world({ windows: 1 });
    await w.fire('push', push(data));
    assert.equal(w.shown.length, 1, JSON.stringify(data));
    assert.equal(w.shown[0]!.title, 'house: something new');
    assert.equal(w.shown[0]!.options.body, 'Open it.');
    assert.equal(w.shown[0]!.options.data.url, '/?via=push');
    assert.deepEqual([w.posted, w.told], [[], []]);
  }
});

test('a tap opens only a page of the site: anything else opens Today', async () => {
  for (const url of ['https://evil.example/x', '//evil.example/x', '/\\evil.example', 'javascript:alert(1)', '', 42]) {
    const w = world();
    await w.fire('push', push({ id: 's1', title: 't', body: 'b', url }));
    assert.equal(w.shown[0]!.options.data.url, '/?via=push', String(url));
  }
});

test('the push is shown first: a receipt that fails, or no subscription to name, takes nothing from it', async () => {
  const offline = world({ receiptFails: true });
  await offline.fire('push', push({ id: 's1', title: 't', body: 'b', url: '/' }));
  assert.equal(offline.shown.length, 1);
  const none = world({ subscribed: false, windows: 1 });
  await none.fire('push', push({ id: 's1', title: 't', body: 'b', url: '/health' }));
  assert.equal(none.shown.length, 1);
  assert.deepEqual(none.posted, []);
});

test('a tap focuses the app and opens its page there; with no window open, it opens one', async () => {
  const open = world({ windows: 1 });
  let closed = 0;
  await open.fire('notificationclick', { notification: { close: () => { closed++; }, data: { url: '/p/p_1?via=push' } } });
  assert.equal(closed, 1);
  assert.deepEqual(open.did, ['focus 0', `navigate 0 ${ORIGIN}/p/p_1?via=push`]);
  const shut = world();
  await shut.fire('notificationclick', { notification: { close: () => {}, data: { url: '/?via=push' } } });
  assert.deepEqual(shut.did, [`open ${ORIGIN}/?via=push`]);
  const odd = world();
  await odd.fire('notificationclick', { notification: { close: () => {}, data: null } });
  assert.deepEqual(odd.did, [`open ${ORIGIN}/?via=push`], 'no page named: Today');
});

test('a new version takes over at once, and handles no fetch: no page is kept offline', async () => {
  const w = world();
  await w.fire('install', {});
  await w.fire('activate', {});
  assert.deepEqual(w.did, ['skipWaiting', 'claim']);
  assert.equal(w.on.fetch, undefined);
});
