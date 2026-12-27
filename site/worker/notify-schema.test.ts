// The tables of the site's own pushes:
// the devices that take them, and every message sent, by which way.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './lib/testdb.ts';

test('a device is kept by its push service address, https only; a send says which way it went, and a test is to one device by the app', () => {
  const { raw } = testDb();
  const device = (endpoint: string) => () => raw.prepare(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at) VALUES (?, 'k', 'a', 'iPhone', 1)`).run(endpoint);
  assert.throws(device('http://web.push.apple.com/x'), 'not https');
  assert.doesNotThrow(device('https://web.push.apple.com/x'));
  assert.throws(device('https://web.push.apple.com/x'), 'one row a device');
  const send = (id: string, kind: string, via: string, endpoint: string | null, seen: number | null = null) => () => raw.prepare(
    `INSERT INTO sends (id, at, kind, title, message, click, via, found, items, endpoint, seen_at) VALUES (?, 1, ?, 't', 'm', NULL, ?, 1, 1, ?, ?)`,
  ).run(id, kind, via, endpoint, seen);
  assert.throws(send('a', 'opportunity', 'mail', null), 'a way that is not one');
  assert.throws(send('b', 'weather', 'app', null), 'a kind that is not one');
  assert.throws(send('c', 'test', 'app', null), 'a test names its device');
  assert.throws(send('d', 'test', 'ntfy', 'https://web.push.apple.com/x'), 'a test goes by the app');
  assert.throws(send('e', 'source', 'app', 'https://web.push.apple.com/x'), 'only a test names one device');
  assert.throws(send('f', 'source', 'ntfy', null, 5), 'nothing by ntfy is ever seen: it sends no receipt');
  assert.doesNotThrow(send('g', 'test', 'app', 'https://web.push.apple.com/x', 5));
  assert.doesNotThrow(send('h', 'opportunity', 'app', null, 5));
  assert.doesNotThrow(send('i', 'opportunity', 'ntfy', null));
});
