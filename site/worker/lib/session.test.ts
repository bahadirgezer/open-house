import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signSession, verifySession, passwordMatches, readCookie } from './session.ts';

const SECRET = 'a-test-session-secret';

test('a freshly signed token verifies', async () => {
  const expires = 2_000_000_000_000;
  const token = await signSession(SECRET, expires);
  assert.equal(await verifySession(SECRET, token, expires - 1000), true);
});

test('the token carries the expiry followed by a hex signature', async () => {
  const token = await signSession(SECRET, 1_700_000_000_000);
  const [exp, sig, ...rest] = token.split('.');
  assert.equal(rest.length, 0);
  assert.equal(exp, '1700000000000');
  assert.match(sig!, /^[0-9a-f]{64}$/);
});

test('a tampered signature fails', async () => {
  const expires = 2_000_000_000_000;
  const token = await signSession(SECRET, expires);
  const [exp, sig] = token.split('.');
  const flipped = sig![0] === 'a' ? 'b' : 'a';
  const tampered = `${exp}.${flipped}${sig!.slice(1)}`;
  assert.equal(await verifySession(SECRET, tampered, expires - 1000), false);
});

test('a tampered expiry fails', async () => {
  const expires = 1_000;
  const token = await signSession(SECRET, expires);
  const sig = token.split('.')[1];
  assert.equal(await verifySession(SECRET, `9999999999999.${sig}`, 2_000), false);
});

test('an expired token fails', async () => {
  const expires = 1_000_000;
  const token = await signSession(SECRET, expires);
  assert.equal(await verifySession(SECRET, token, expires + 1), false);
});

test('a signature over the bare expiry is not a session token', async () => {
  // The two HMAC uses are domain-separated: a session MACs `session|<expiry>`, so
  // a digest over the number alone — whatever produced it — must not verify.
  const expires = 2_000_000_000_000;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const raw = await crypto.subtle.sign(
    { name: 'HMAC', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(String(expires)),
  );
  const hex = [...new Uint8Array(raw)].map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(await verifySession(SECRET, `${expires}.${hex}`, expires - 1000), false);
});

test('a token signed with another secret fails', async () => {
  const expires = 2_000_000_000_000;
  const token = await signSession('some-other-secret', expires);
  assert.equal(await verifySession(SECRET, token, expires - 1000), false);
});

test('a missing or malformed token fails', async () => {
  assert.equal(await verifySession(SECRET, null, 1_000), false);
  assert.equal(await verifySession(SECRET, '', 1_000), false);
  assert.equal(await verifySession(SECRET, 'nonsense', 1_000), false);
  assert.equal(await verifySession(SECRET, 'abc.def', 1_000), false);
  assert.equal(await verifySession(SECRET, '2000000000000.zz', 1_000), false);
});

test('passwordMatches accepts the right password and rejects the wrong one', async () => {
  assert.equal(await passwordMatches(SECRET, 'a', 'a'), true);
  assert.equal(await passwordMatches(SECRET, 'a', 'b'), false);
  assert.equal(await passwordMatches(SECRET, '', 'x'), false);
  assert.equal(await passwordMatches(SECRET, 'x', ''), false);
});

test('an empty password never authenticates, however the deployment is configured', async () => {
  // An unset ADMIN_PASSWORD used to make the empty form field the right answer.
  assert.equal(await passwordMatches(SECRET, '', ''), false);
  assert.equal(await passwordMatches(SECRET, '', 'x'), false);
  assert.equal(await passwordMatches(SECRET, 'x', undefined as unknown as string), false);
  assert.equal(await passwordMatches('', 'x', 'x'), false);
});

test('passwordMatches is not fooled by a prefix', async () => {
  assert.equal(await passwordMatches(SECRET, 'hunter', 'hunter2'), false);
  assert.equal(await passwordMatches(SECRET, 'hunter2', 'hunter2'), true);
});

test('readCookie finds a named cookie among others', () => {
  assert.equal(readCookie('a=1; admin_session=abc.def; b=2', 'admin_session'), 'abc.def');
});

test('readCookie handles the single-cookie and no-space cases', () => {
  assert.equal(readCookie('admin_session=abc.def', 'admin_session'), 'abc.def');
  assert.equal(readCookie('a=1;admin_session=abc.def', 'admin_session'), 'abc.def');
});

test('readCookie returns null when the cookie or header is missing', () => {
  assert.equal(readCookie('a=1; b=2', 'admin_session'), null);
  assert.equal(readCookie(null, 'admin_session'), null);
  assert.equal(readCookie('', 'admin_session'), null);
});

test('readCookie does not match a cookie whose name merely ends with the wanted name', () => {
  assert.equal(readCookie('not_admin_session=nope; admin_session=yes', 'admin_session'), 'yes');
  assert.equal(readCookie('not_admin_session=nope', 'admin_session'), null);
});
