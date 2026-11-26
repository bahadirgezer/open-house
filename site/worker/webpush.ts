// Web Push from the Worker, with WebCrypto alone: a message
// encrypted for one device (RFC 8291, aes128gcm) and signed as the site (RFC 8292, VAPID), posted
// to that device's push service. What is sent, and when, is push.ts's; this sends one message to
// one device and says what its push service did with it. The push service knows the site by its
// key, so who else sends from the Worker's address (ntfy's trouble) is no
// matter here.

import { SITE } from './lib/site-address.ts';

const TTL = 86_400;     // seconds a push service keeps a message for a device that is away
const RS = 4096;        // RFC 8291 record size: one record holds any message (4 KB at most, Apple)
const HOUR = 3_600_000;
const LIFE = 12 * HOUR; // how long a token is good for: Apple refuses one good for more than a day

export const b64u = {
  enc(bytes: Uint8Array): string {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(text: string): Uint8Array {
    const s = text.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
  },
};

const utf8 = new TextEncoder();

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** ECDH with the other side's key, which WebCrypto names `public`. The Workers types call it
 *  `$public`, the name of the C++ field they are made from; the runtime takes `public`. */
const ecdh = (them: CryptoKey) => ({ name: 'ECDH', public: them }) as unknown as SubtleCryptoDeriveKeyAlgorithm;

/** RFC 5869 HKDF with SHA-256, extract and expand in one. */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** What a browser's subscription gives for encrypting to it: its public key and its secret. */
export interface Keys { p256dh: string; auth: string }
/** A device the site may push to: where its push service takes its messages, and its keys. */
export interface Device extends Keys { endpoint: string }

/** RFC 8291: `payload` encrypted for the device whose keys these are, as one aes128gcm record,
 *  the salt and the site's key for this message in front. `fixed` is for RFC 8291's own example:
 *  live, both are new for every message. */
export async function encrypt(
  payload: Uint8Array, keys: Keys, fixed: { salt?: Uint8Array; server?: { privateKey: CryptoKey; publicRaw: Uint8Array } } = {},
): Promise<Uint8Array> {
  const ua = b64u.dec(keys.p256dh);
  const server = fixed.server ?? await (async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    return { privateKey: pair.privateKey, publicRaw: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer) };
  })();
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const them = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits(ecdh(them), server.privateKey, 256));
  const ikm = await hkdf(b64u.dec(keys.auth), shared, concat(utf8.encode('WebPush: info\0'), ua, server.publicRaw), 32);
  const cek = await hkdf(salt, ikm, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // The payload, then 2: the last record's delimiter, with no padding after it.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(payload, new Uint8Array([2]))));
  const head = new Uint8Array(21);
  head.set(salt);
  new DataView(head.buffer).setUint32(16, RS);
  head[20] = server.publicRaw.length;
  return concat(head, server.publicRaw, sealed);
}

/** The site's VAPID key, from the secret VAPID_KEY: a P-256 private key as JWK. `publicKey` is
 *  its public point as a browser subscribes with it (uncompressed, base64url). */
export interface Vapid { sign: CryptoKey; publicKey: string }

/** The site's key from its secret. A secret that is not one throws a sentence of its own: a
 *  parser's message would quote the secret. */
export async function vapidKey(secret: string): Promise<Vapid> {
  const wrong = new Error('VAPID_KEY is not a P-256 private key as JWK');
  let jwk: JsonWebKey;
  try {
    jwk = JSON.parse(secret) as JsonWebKey;
  } catch {
    throw wrong;
  }
  if (jwk?.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y) throw wrong;
  const sign = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: jwk.d, x: jwk.x, y: jwk.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { sign, publicKey: b64u.enc(concat(new Uint8Array([4]), b64u.dec(jwk.x), b64u.dec(jwk.y))) };
}

let kept: { secret: string; key: Promise<Vapid | null> } | undefined;

/** The site's key for its pushes to the app, from VAPID_KEY, made once an isolate; null without
 *  one. One that is not a key is said in the log, in a sentence that quotes none of it, and the
 *  site goes on as without one. */
export function appKey(env: { VAPID_KEY?: string }): Promise<Vapid | null> {
  const secret = env.VAPID_KEY;
  if (!secret) return Promise.resolve(null);
  if (kept?.secret !== secret) {
    kept = {
      secret,
      key: vapidKey(secret).catch(() => {
        console.error({ message: 'VAPID_KEY is not a P-256 private key as JWK: nothing goes by the app' });
        return null;
      }),
    };
  }
  return kept.key;
}

const tokens = new Map<string, { jwt: string; until: number }>();

/** RFC 8292: the token for one push service, ES256 over its origin, an expiry and the site. Made
 *  at most once an hour for each service and key (Apple asks for no more), kept by the isolate. */
export async function vapidJwt(key: Vapid, aud: string, now: number): Promise<string> {
  const id = `${key.publicKey} ${aud} ${SITE}`;
  const kept = tokens.get(id);
  if (kept && now < kept.until) return kept.jwt;
  // `sub`: who sends, for the push service. Apple takes a URL or a mailto:, and the site names nobody's address.
  const part = (o: object) => b64u.enc(utf8.encode(JSON.stringify(o)));
  const signed = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp: Math.floor((now + LIFE) / 1000), sub: SITE })}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.sign, utf8.encode(signed)));
  const jwt = `${signed}.${b64u.enc(sig)}`;
  tokens.set(id, { jwt, until: now + HOUR });
  return jwt;
}

/** What a push service did with one message: took it (201); the device is gone, never to be
 *  tried again (404, 410); try later (429, 5xx); or refused it for good (any other). */
export type Answer = 'taken' | 'gone' | 'later' | 'refused';

/** Post one message to one device. A send that hangs past `waitMs` is given up, which throws:
 *  whether it arrived is then not known. A device whose key cannot be encrypted to is refused
 *  before anything is posted. Every answer but a 201 says why in the log: the push service's
 *  host, the status and its reason, never the device's address or keys. */
export async function webPush(key: Vapid, device: Device, message: object, now: number, send: typeof fetch, waitMs: number): Promise<Answer> {
  const url = new URL(device.endpoint);
  let body: Uint8Array;
  try {
    body = await encrypt(utf8.encode(JSON.stringify(message)), device);
  } catch {
    console.error({ message: 'web push refused', host: url.host, status: null, reason: 'its key could not be used to encrypt' });
    return 'refused';
  }
  const jwt = await vapidJwt(key, url.origin, now);
  const res = await send(device.endpoint, {
    method: 'POST', body, signal: AbortSignal.timeout(waitMs),
    headers: { authorization: `vapid t=${jwt}, k=${key.publicKey}`, ttl: String(TTL), urgency: 'high', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream' },
  });
  if (res.status >= 200 && res.status < 300) return 'taken';
  const answer: Answer = res.status === 404 || res.status === 410 ? 'gone' : res.status === 429 || res.status >= 500 ? 'later' : 'refused';
  let reason: string | null = null;
  try {
    const said = await res.text();
    try {
      const r = (JSON.parse(said) as { reason?: unknown }).reason;
      reason = typeof r === 'string' ? r : null;
    } catch {
      reason = said.split(device.endpoint).join('[device]').split(url.pathname).join('[device]').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
    }
  } catch {
    reason = null;
  }
  console.error({ message: 'web push refused', host: url.host, status: res.status, reason });
  return answer;
}
