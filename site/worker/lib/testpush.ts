// For the tests of the site's own pushes: a device with real keys,
// as a browser's subscription gives them; the site's VAPID key, as the secret holds it; and a
// message read as the device reads it, RFC 8291 backwards. Test code only.

import assert from 'node:assert/strict';
import { b64u } from '../webpush.ts';

const utf8 = new TextEncoder();

/** A P-256 key given as its private scalar and its uncompressed public point, as a JWK. */
export function jwkOf(d: string, pub: string): JsonWebKey {
  const p = b64u.dec(pub);
  return { kty: 'EC', crv: 'P-256', d, x: b64u.enc(p.slice(1, 33)), y: b64u.enc(p.slice(33, 65)), ext: true };
}

export interface TestDevice { endpoint: string; p256dh: string; auth: string; d: string }

/** A device of the test's own at `endpoint`, with keys made for it. */
export async function testDevice(endpoint = 'https://web.push.apple.com/QGJx-device-token'): Promise<TestDevice> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer);
  return { endpoint, p256dh: b64u.enc(raw), auth: b64u.enc(crypto.getRandomValues(new Uint8Array(16))), d: jwk.d! };
}

/** A VAPID key like the secret's (a P-256 private key as JWK), and its public half for checking. */
export async function siteKey(): Promise<{ secret: string; check: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey;
  return { secret: JSON.stringify({ kty: 'EC', crv: 'P-256', d: jwk.d, x: jwk.x, y: jwk.y }), check: pair.publicKey };
}

/** What the device makes of a message body: RFC 8291 backwards, with its own private key. */
export async function decrypt(body: Uint8Array, uaPrivate: string, uaPublic: string, auth: string): Promise<string> {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset).getUint32(16);
  const idlen = body[20]!;
  const asPublic = body.slice(21, 21 + idlen);
  const sealed = body.slice(21 + idlen);
  assert.equal(rs, 4096);
  assert.ok(sealed.length <= rs, 'one record');
  const me = await crypto.subtle.importKey('jwk', jwkOf(uaPrivate, uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const them = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: them }, me, 256));
  const hkdf = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: s, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const info = new Uint8Array([...utf8.encode('WebPush: info\0'), ...b64u.dec(uaPublic), ...asPublic]);
  const ikm = await hkdf(b64u.dec(auth), shared, info, 32);
  const cek = await hkdf(salt, ikm, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, sealed));
  assert.equal(plain[plain.length - 1], 2, 'the last record, with no padding after it');
  return new TextDecoder().decode(plain.slice(0, -1));
}

/** A message as `device` reads it. */
export async function readMessage(body: Uint8Array, device: TestDevice): Promise<{ id: string; title: string; body: string; url: string }> {
  return JSON.parse(await decrypt(body, device.d, device.p256dh, device.auth)) as { id: string; title: string; body: string; url: string };
}
