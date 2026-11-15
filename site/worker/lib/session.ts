// Session cookies and the password check. Every comparison of a secret runs through
// crypto.subtle.verify, never `===` on strings.

import { OWNER } from '../people.ts';

const ALG = { name: 'HMAC', hash: 'SHA-256' } as const;

function bytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function toHex(b: Uint8Array): string {
  let out = '';
  for (const x of b) out += x.toString(16).padStart(2, '0');
  return out;
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function key(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', bytes(secret), ALG, false, ['sign', 'verify']);
}

// The same secret keys two different MACs. Each one signs its own name along with
// its value, so a digest minted for one use can never be presented as the other.
const sessionPayload = (expiresAtMs: string | number) => `session|${expiresAtMs}`;
const passwordPayload = (value: string) => `password|${value}`;
const personPayload = (person: string, signedInAt: string, renewedAt: string) => `session2|${person}|${signedInAt}|${renewedAt}`;
const codePayload = (email: string, code: string) => `code|${email}|${code}`;

/** What a session cookie holds: who, when they signed in, and when it was last renewed. */
export interface PersonSession { person: string; signedInAt: number; renewedAt: number }

/** How long a v1 cookie was given (auth.ts before the house hunts): its sign-in is read as that long before its expiry. */
const V1_FOR = 30 * 86_400_000;

/** A session that names its person: "2.<person>.<signedInAt>.<renewedAt>.<hex hmac>", the MAC over all three. */
export async function signPersonSession(secret: string, s: PersonSession): Promise<string> {
  const [at, renewed] = [String(s.signedInAt), String(s.renewedAt)];
  const sig = await crypto.subtle.sign(ALG, await key(secret), bytes(personPayload(s.person, at, renewed)));
  return `2.${s.person}.${at}.${renewed}.${toHex(new Uint8Array(sig))}`;
}

/** The session a cookie holds, when this secret signed it, or null. A v1 cookie, "<expiresAtMs>.<hmac>"
 *  from before people signed in as themselves, is the owner's until its own expiry. How long a v2
 *  session lasts is the caller's to say (auth.ts signedIn). */
export async function readPersonSession(secret: string, token: string | null, nowMs: number): Promise<PersonSession | null> {
  if (!token) return null;
  if (!token.startsWith('2.')) {
    if (!(await verifySession(secret, token, nowMs))) return null;
    const at = Number(token.slice(0, token.indexOf('.'))) - V1_FOR;
    return { person: OWNER, signedInAt: at, renewedAt: at };
  }
  const parts = token.split('.');
  if (parts.length !== 5) return null;
  const [, person, at, renewed, sigHex] = parts as [string, string, string, string, string];
  if (!/^u_[a-z0-9]{10}$/.test(person) || !/^\d{1,16}$/.test(at) || !/^\d{1,16}$/.test(renewed)) return null;
  const sig = fromHex(sigHex);
  if (!sig) return null;
  try {
    if (!(await crypto.subtle.verify(ALG, await key(secret), sig, bytes(personPayload(person, at, renewed))))) return null;
  } catch {
    return null;
  }
  return { person, signedInAt: Number(at), renewedAt: Number(renewed) };
}

export async function signSession(secret: string, expiresAtMs: number): Promise<string> {
  const payload = String(expiresAtMs);
  const sig = await crypto.subtle.sign(ALG, await key(secret), bytes(sessionPayload(payload)));
  return `${payload}.${toHex(new Uint8Array(sig))}`;
}

export async function verifySession(secret: string, token: string | null, nowMs: number): Promise<boolean> {
  if (!token) return false;

  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sigHex = token.slice(dot + 1);

  if (!/^\d+$/.test(payload)) return false;
  const expiresAt = Number(payload);
  if (!Number.isSafeInteger(expiresAt) || nowMs > expiresAt) return false;

  const sig = fromHex(sigHex);
  if (!sig) return false;

  try {
    return await crypto.subtle.verify(ALG, await key(secret), sig, bytes(sessionPayload(payload)));
  } catch {
    return false;
  }
}

const signinPayload = (data: string) => `signin|${data}`;

function b64url(s: string): string {
  let bin = '';
  for (const b of bytes(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    // Only bytes this site signed get here (readSignin checks the MAC first).
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** What the sign-in cookie carries from the email page to the code page (signin.ts): the address,
 *  where to go after, whether the last ask was refused, and when it was asked. */
export interface SigninState { email: string; next: string; wait: boolean; at: number }

/** The sign-in cookie's value: "<base64url JSON>.<hex hmac>", the MAC over the JSON's encoding. */
export async function signSignin(secret: string, s: SigninState): Promise<string> {
  const data = b64url(JSON.stringify([s.email, s.next, s.wait ? 1 : 0, s.at]));
  const sig = await crypto.subtle.sign(ALG, await key(secret), bytes(signinPayload(data)));
  return `${data}.${toHex(new Uint8Array(sig))}`;
}

/** What a sign-in cookie holds, when this secret signed it, or null. How long it lasts is the caller's. */
export async function readSignin(secret: string, token: string | null): Promise<SigninState | null> {
  const dot = token?.lastIndexOf('.') ?? -1;
  const sig = dot > 0 ? fromHex(token!.slice(dot + 1)) : null;
  if (!sig) return null;
  const data = token!.slice(0, dot);
  try {
    if (!(await crypto.subtle.verify(ALG, await key(secret), sig, bytes(signinPayload(data))))) return null;
    const [email, next, wait, at] = JSON.parse(fromB64url(data) ?? 'null') as unknown[];
    if (typeof email !== 'string' || typeof next !== 'string' || (wait !== 0 && wait !== 1) || !Number.isSafeInteger(at)) return null;
    return { email, next, wait: wait === 1, at: at as number };
  } catch {
    return null;
  }
}

/** A sign-in code, as it is kept (people.ts askCode): the HMAC of the address and the code, in hex. */
export async function codeHash(secret: string, email: string, code: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.sign(ALG, await key(secret), bytes(codePayload(email, code)))));
}

/** Whether `code` is the one kept for `email` as `hash`: compared by crypto.subtle.verify. */
export async function codeMatches(secret: string, email: string, code: string, hash: string): Promise<boolean> {
  const mac = fromHex(hash);
  if (!secret || !mac) return false;
  return crypto.subtle.verify(ALG, await key(secret), mac, bytes(codePayload(email, code)));
}

export async function passwordMatches(secret: string, candidate: string, actual: string): Promise<boolean> {
  // No key, no password, no stored password: no match. Without this an unset
  // ADMIN_PASSWORD would make the empty form field the right answer.
  if (!secret || !candidate || !actual) return false;

  // HMAC both sides under the same key and let crypto.subtle.verify do the
  // comparison: equal-length digests, compared in constant time.
  const k = await key(secret);
  const expected = await crypto.subtle.sign(ALG, k, bytes(passwordPayload(actual)));
  return crypto.subtle.verify(ALG, k, expected, bytes(passwordPayload(candidate)));
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;

  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    return part.slice(eq + 1).trim();
  }
  return null;
}
