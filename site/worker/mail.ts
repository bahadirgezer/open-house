// The code mail: from the address the site's mail goes by (lib/site-address.ts), in plain text with no
// link, through the API of the one provider this file speaks to, Zoho Mail; to send by a different one,
// write this file anew. The refresh token is traded for an access token, which is held for its hour,
// then the send. It goes out after the reply (ctx.waitUntil), where nobody waits for it: a mail that
// cannot go is false and a log line that names the step and its status, never the address or a secret;
// never an error.

import type { Env } from './env.ts';
import { possessive } from './crew.ts';
import { MAIL_FROM, siteName } from './lib/site-address.ts';

const TOKEN_URL = 'https://accounts.zoho.eu/oauth/v2/token';
const sendUrl = (account: string) => `https://mail.zoho.eu/api/accounts/${encodeURIComponent(account)}/messages`;
/** A call that hangs is given up after this long, and the mail is not sent. */
const WAIT_MS = 10_000;

/** The code mail's subject and words, exactly. A line for each hunt someone else added them to, in
 *  their order: "Lena added you to Mom & Dad’s house hunt on homes.example."; none
 *  for a hunt they added themselves to. */
export function codeMailText(m: { code: string; hunts: Array<{ hunt: string; inviter: string | null }> }): { subject: string; body: string } {
  const added = m.hunts.filter((h) => h.inviter).map((h) => `${h.inviter} added you to ${possessive(h.hunt)} house hunt on ${siteName()}.`);
  const lines = [
    ...(added.length ? [...added, ''] : []),
    `Your code: ${m.code}`,
    '',
    `It works for 15 minutes. Nobody from ${siteName()} will ever ask you for it.`,
    'If you didn\'t ask for a code, ignore this mail.',
  ];
  return { subject: `${m.code} is your code for ${siteName()}`, body: lines.join('\n') };
}

const set = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';

const SECRETS = ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN', 'ZOHO_ACCOUNT_ID'] as const;

/** Sign-in by email is set up: all four of the provider's secrets are there, none empty. */
export function mailReady(env: Env): boolean {
  return SECRETS.every((name) => set(env[name]));
}

/** Mail half set up: the names of the secrets that are missing or empty, when at least one is there. A site with none
 *  has no mail, on purpose, and nothing is missing. */
export function mailLacks(env: Env): string[] {
  const missing = SECRETS.filter((name) => !set(env[name]));
  return missing.length < SECRETS.length ? missing : [];
}

let lacked = '';
/** Says in the log that mail is half set up, once an isolate: the names, never a value. */
export function sayHalfSet(env: Env): void {
  const missing = mailLacks(env);
  if (missing.join() === lacked) return;
  lacked = missing.join();
  if (missing.length) console.error({ message: 'sign-in by email is half set up: nobody can get a code', missing });
}

/**
 * The access token this isolate holds, and the secrets it was made with. The provider takes 10 token
 * requests in 10 minutes, and a token lasts an hour, so a burst of code mails shares one
 * instead of being refused. Held only in memory, never stored: a new isolate makes its own.
 */
let held: { key: string; token: string; until: number } | null = null;
/** A token is given up this long before the provider says it ends, so none expires mid-send. */
const MARGIN_MS = 5 * 60_000;

/** A token request on its way, which sends that start meanwhile wait for instead of asking again. */
let asking: { key: string; reply: Promise<string | null> } | null = null;

/** Tests start with no token held. */
export function forgetMailToken(): void {
  held = null;
  asking = null;
}

/** An access token for these secrets: the one held, the one on its way, or a new one. */
function accessToken(env: Env, f: typeof fetch, now: () => number): Promise<string | null> {
  const key = `${env.ZOHO_CLIENT_ID}\n${env.ZOHO_REFRESH_TOKEN}`;
  if (held && held.key === key && now() < held.until) return Promise.resolve(held.token);
  if (asking && asking.key === key) return asking.reply;
  const reply = newToken(env, f, now, key).finally(() => {
    if (asking?.reply === reply) asking = null;
  });
  asking = { key, reply };
  return reply;
}

async function newToken(env: Env, f: typeof fetch, now: () => number, key: string): Promise<string | null> {
  // The secrets go in the body of a POST, never in an address, where logs keep them.
  const t = await f(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(WAIT_MS),
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.ZOHO_REFRESH_TOKEN!, client_id: env.ZOHO_CLIENT_ID!, client_secret: env.ZOHO_CLIENT_SECRET! }).toString(),
  });
  const reply = t.ok ? ((await t.json()) as { access_token?: unknown; expires_in?: unknown }) : {};
  if (typeof reply.access_token !== 'string' || reply.access_token === '') {
    console.error({ message: 'mail not sent', step: 'token', status: t.status });
    return null;
  }
  // The provider says 3600 seconds; anything else is held an hour at most.
  const seconds = typeof reply.expires_in === 'number' && reply.expires_in > 0 ? Math.min(reply.expires_in, 3600) : 3600;
  held = { key, token: reply.access_token, until: now() + seconds * 1000 - MARGIN_MS };
  return reply.access_token;
}

/** Send `m`: true when the provider took it. Never throws. */
export async function sendMail(env: Env, m: { to: string; subject: string; body: string }, f: typeof fetch = fetch, now: () => number = Date.now): Promise<boolean> {
  if (!mailReady(env)) return false;
  try {
    // A held token the provider refuses (revoked, or the send token rotated) is dropped, and the mail
    // tried once more with a new one.
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await accessToken(env, f, now);
      if (token === null) return false;
      const s = await f(sendUrl(env.ZOHO_ACCOUNT_ID!), {
        method: 'POST', headers: { Authorization: `Zoho-oauthtoken ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(WAIT_MS),
        body: JSON.stringify({ fromAddress: MAIL_FROM, toAddress: m.to, subject: m.subject, content: m.body, mailFormat: 'plaintext', askReceipt: 'no' }),
      });
      if (s.ok) return true;
      if (s.status === 401) {
        if (held?.token === token) held = null; // Not a newer one another send just got.
        continue;
      }
      console.error({ message: 'mail not sent', step: 'send', status: s.status });
      return false;
    }
    console.error({ message: 'mail not sent', step: 'send', status: 401 });
    return false;
  } catch (err) {
    console.error({ message: 'mail not sent', error: err instanceof Error ? err.name : 'unknown' });
    return false;
  }
}
