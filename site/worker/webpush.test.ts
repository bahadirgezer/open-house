// The site's own pushes, as the push service sees them: a message
// encrypted for one device (RFC 8291) and signed as the site (RFC 8292, VAPID).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE } from './lib/site-address.ts';
import { b64u, encrypt, vapidJwt, vapidKey, webPush } from './webpush.ts';
import { decrypt, jwkOf, siteKey, testDevice as device } from './lib/testpush.ts';

// RFC 8291, section 5 and appendix A: the example message, its keys and salt, and its output.
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  header: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
};
const NOW = Date.UTC(2026, 10, 26, 10, 0);
const enc = new TextEncoder();

test("RFC 8291's example: its keys and salt give its message, byte for byte", async () => {
  const privateKey = await crypto.subtle.importKey('jwk', jwkOf(RFC.asPrivate, RFC.asPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const body = await encrypt(enc.encode(RFC.plaintext), { p256dh: RFC.uaPublic, auth: RFC.auth },
    { salt: b64u.dec(RFC.salt), server: { privateKey, publicRaw: b64u.dec(RFC.asPublic) } });
  assert.deepEqual([...body], [...b64u.dec(RFC.header), ...b64u.dec(RFC.ciphertext)]);
  assert.equal(await decrypt(body, RFC.uaPrivate, RFC.uaPublic, RFC.auth), RFC.plaintext);
});

test('a message the site encrypts, its device reads; with a fresh key and salt every time', async () => {
  const d = await device();
  const text = JSON.stringify({ id: 'x', title: 'Opportunity: 1 bed in Brussels', body: '€ 277.000, 1 bedroom, 71 m²', url: '/p/p_1?via=push' });
  const [one, two] = [await encrypt(enc.encode(text), d), await encrypt(enc.encode(text), d)];
  assert.equal(await decrypt(one, d.d, d.p256dh, d.auth), text);
  assert.equal(await decrypt(two, d.d, d.p256dh, d.auth), text);
  assert.notDeepEqual([...one.slice(0, 16)], [...two.slice(0, 16)], 'a new salt for each message');
  assert.notDeepEqual([...one.slice(21, 86)], [...two.slice(21, 86)], 'a new key of the site for each message');
});

test('the VAPID token: ES256 over its push service, the site and an expiry under a day, and the public key beside it', async () => {
  const { secret, check } = await siteKey();
  const key = await vapidKey(secret);
  const jwk = JSON.parse(secret) as JsonWebKey;
  assert.deepEqual([...b64u.dec(key.publicKey)], [4, ...b64u.dec(jwk.x!), ...b64u.dec(jwk.y!)], 'the uncompressed point a browser subscribes with');
  const jwt = await vapidJwt(key, 'https://web.push.apple.com', NOW);
  const [head, claims, sig] = jwt.split('.') as [string, string, string];
  assert.deepEqual(JSON.parse(new TextDecoder().decode(b64u.dec(head))), { typ: 'JWT', alg: 'ES256' });
  const c = JSON.parse(new TextDecoder().decode(b64u.dec(claims))) as { aud: string; exp: number; sub: string };
  assert.equal(c.aud, 'https://web.push.apple.com');
  assert.equal(c.sub, SITE);
  assert.match(SITE, /^https:\/\/[^/@]+$/, 'Apple takes a URL or a mailto: here, and the site names nobody’s');
  assert.ok(c.exp * 1000 > NOW + 3_600_000 && c.exp * 1000 < NOW + 86_400_000, 'good for hours, and under a day (Apple refuses a token valid longer)');
  assert.equal(b64u.dec(sig).length, 64, 'r and s, as JWS writes ES256');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, check, b64u.dec(sig), enc.encode(`${head}.${claims}`)));
  assert.equal(await vapidJwt(key, 'https://web.push.apple.com', NOW + 1_800_000), jwt, 'one token a push service an hour: Apple asks for no more');
  assert.notEqual(await vapidJwt(key, 'https://web.push.apple.com', NOW + 3_700_000), jwt, 'a new one after the hour');
  assert.notEqual(await vapidJwt(key, 'https://fcm.googleapis.com', NOW), jwt, 'each push service its own');
  await assert.rejects(vapidKey('{"kty":"EC","crv":"P-384","d":"a","x":"b","y":"c"}'), /P-256/);
});

test('one message posted to its device: the headers Apple asks for, signed for that service, readable by the device alone', async () => {
  const d = await device();
  const { secret } = await siteKey();
  const key = await vapidKey(secret);
  let got: { url: string; init: RequestInit } | null = null;
  const send = (async (url: unknown, init?: RequestInit) => ((got = { url: String(url), init: init! }), new Response(null, { status: 201 }))) as typeof fetch;
  const message = { id: 's1', title: 'Notifications are on', body: 'A test.', url: '/notifications' };
  assert.equal(await webPush(key, d, message, NOW, send, 4000), 'taken');
  assert.equal(got!.url, d.endpoint);
  const h = got!.init.headers as Record<string, string>;
  assert.equal(got!.init.method, 'POST');
  assert.equal(h.ttl, '86400');
  assert.equal(h.urgency, 'high');
  assert.equal(h['content-encoding'], 'aes128gcm');
  assert.match(h.authorization!, new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${key.publicKey}$`));
  const claims = JSON.parse(new TextDecoder().decode(b64u.dec(h.authorization!.slice(8).split('.')[1]!))) as { aud: string };
  assert.equal(claims.aud, 'https://web.push.apple.com', 'the token names the origin of the device’s own push service');
  assert.deepEqual(JSON.parse(await decrypt(new Uint8Array(got!.init.body as Uint8Array), d.d, d.p256dh, d.auth)), message);
  assert.ok(got!.init.signal instanceof AbortSignal, 'a send that hangs is given up');
});

test("what the push service answered: 201 taken; 404 and 410 gone; 429 and 5xx later; any other refused, said in the log without the device's address or keys", async (t) => {
  const d = await device();
  const key = await vapidKey((await siteKey()).secret);
  const logged = t.mock.method(console, 'error', () => {});
  const answer = async (status: number, body = '') => webPush(key, d, { id: 'x', title: 't', body: 'b', url: '/' }, NOW, (async () => new Response(status === 201 ? null : body, { status })) as typeof fetch, 4000);
  assert.equal(await answer(201), 'taken');
  assert.equal(await answer(410, '{"reason":"Unregistered"}'), 'gone');
  assert.equal(await answer(404, '{"reason":"BadPath"}'), 'gone');
  assert.equal(await answer(429, '{"reason":"TooManyRequests"}'), 'later');
  assert.equal(await answer(503, '{"reason":"ServiceUnavailable"}'), 'later');
  assert.equal(await answer(403, `{"reason":"BadJwtToken","device":"${d.endpoint}"}`), 'refused');
  assert.equal(await answer(413, 'too large'), 'refused');
  const said = logged.mock.calls.map((c) => c.arguments[0] as Record<string, unknown>);
  assert.equal(said.length, 6, 'every answer but a 201 is logged');
  assert.deepEqual(said[5], { message: 'web push refused', host: 'web.push.apple.com', status: 413, reason: 'too large' });
  assert.equal(said[4]!.reason, 'BadJwtToken', "Apple's reason, from its answer");
  const all = JSON.stringify(said);
  assert.ok(!all.includes('device-token') && !all.includes(d.p256dh) && !all.includes(d.auth), 'never the device’s address or keys');
});

test('a device whose key is no point on the curve is refused before anything is posted, and the log says so', async (t) => {
  const d = await device();
  const broken = { ...d, p256dh: b64u.enc(new Uint8Array([4, ...new Uint8Array(64).fill(7)])) };   // 65 bytes from 0x04, on no curve
  const key = await vapidKey((await siteKey()).secret);
  const logged = t.mock.method(console, 'error', () => {});
  let posted = 0;
  const send = (async () => (posted++, new Response(null, { status: 201 }))) as typeof fetch;
  assert.equal(await webPush(key, broken, { id: 'x', title: 't', body: 'b', url: '/' }, NOW, send, 4000), 'refused');
  assert.equal(posted, 0);
  assert.deepEqual(logged.mock.calls[0]!.arguments[0], { message: 'web push refused', host: 'web.push.apple.com', status: null, reason: 'its key could not be used to encrypt' });
});

test('a key that is not JSON is refused with a sentence of its own: never a piece of the secret', async () => {
  await assert.rejects(vapidKey('{"kty":"EC","d":"secret-part",'), (err: Error) => err.message === 'VAPID_KEY is not a P-256 private key as JWK' && !err.message.includes('secret'));
});
