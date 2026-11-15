// The one door to the owner's phone: ntfy. What is pushed, and when, is decided in push.ts.

import type { Env } from './env.ts';
import { SITE } from './lib/site-address.ts';

/** Whether ntfy may carry a push at all: a topic is set. Without one nothing is posted there. */
export const ntfySet = (env: Env): boolean => typeof env.NTFY_TOPIC === 'string' && env.NTFY_TOPIC.trim() !== '';

/** An HTTP header value must be ASCII; ntfy takes RFC 2047 for the rest. */
function headerValue(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const bytes = new TextEncoder().encode(s);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

/** Push one message. The topic lives here and nowhere else. */
export async function ntfy(
  env: Env, msg: { title: string; message: string; click?: string }, send: typeof fetch = fetch, waitMs = pushWait(env),
): Promise<boolean> {
  const headers: Record<string, string> = { Title: headerValue(msg.title) };
  if (msg.click) headers.Click = msg.click;
  if (env.NTFY_TOKEN) headers.Authorization = `Bearer ${env.NTFY_TOKEN}`;   // a reserved topic: only its owner's token publishes
  const server = (env.NTFY_URL ?? 'https://ntfy.sh').replace(/\/+$/, '');
  // ntfy answers in a fraction of a second or not at all. A send that hangs is given up, which
  // throws, and the push stays due. Giving up does not un-send: a service that took the message
  // and answered too late gets it again, so it may be seen twice. Twice is better than never.
  const res = await send(`${server}/${env.NTFY_TOPIC}`, { method: 'POST', headers, body: msg.message, signal: AbortSignal.timeout(waitMs) });
  if (!res.ok) await sayWhy(env, res);
  return res.ok;
}

const SAID = 200;   // characters of ntfy's answer a refusal's log keeps

/** A refused push says why in the Worker's log (Workers Logs, `wrangler tail`): ntfy's status,
 *  its Retry-After, and the start of its answer. A send that throws is logged by its caller;
 *  without this a refusal would leave no trace. Never the topic or the token: where the answer
 *  repeats either, it is hidden before the answer is cut, so no piece of it is left either. */
async function sayWhy(env: Env, res: Response): Promise<void> {
  let said: string;
  try {
    said = await res.text();
  } catch (err) {
    said = `(not read: ${err instanceof Error ? err.message : String(err)})`;
  }
  for (const [secret, name] of [[env.NTFY_TOKEN, '[token]'], [env.NTFY_TOPIC, '[topic]']] as const) {
    if (secret) said = said.replaceAll(secret, name);
  }
  console.error({ message: 'ntfy refused a push', status: res.status, retry_after: res.headers.get('Retry-After'), body: said.replace(/\s+/g, ' ').trim().slice(0, SAID) });
}

export const MAX_WAIT = 10_000;

/** How long a batch waits for one push, in ms: NTFY_WAIT_MS when it is a whole number from 1
 *  to MAX_WAIT, else 4000. Anything else would make every send throw before it started. */
export function pushWait(env: Env): number {
  const set = Number(env.NTFY_WAIT_MS);
  return Number.isInteger(set) && set > 0 && set <= MAX_WAIT ? set : 4000;
}

const WEEK = 7 * 86_400_000;

/** What the run may ask the site to push, by kind. The site writes every word of it and its
 *  link, and each kind goes out once a week at most: whoever holds the token can ring the phone
 *  only with these words, never with words of its own. A new kind is a change here. */
const NOTES = {
  weekly: { title: "The week's note", message: "This week's homes and the judges' calls are on the site.", path: '/' },
} as const;
export type NoteKind = keyof typeof NOTES;

/** The key of a note of `kind` for the ISO week `at` falls in, in UTC: `weekly-2026-47`. */
export function noteKey(kind: NoteKind, at: number): string {
  const d = new Date(at);
  const thursday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  const year = new Date(thursday).getUTCFullYear();
  const week = 1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / WEEK);
  return `${kind}-${year}-${String(week).padStart(2, '0')}`;
}

/** The note the run asks for, `{"kind", "key"}` and nothing else, as the site pushes it; or why
 *  it is refused. The key is this week's, or last week's for a note sent just after midnight on
 *  Monday, so it is pushed once: the same key again does nothing. */
export function noteFor(body: unknown, now: number): { note: { kind: 'note'; key: string; title: string; message: string; click: string } } | { error: string } {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { error: 'the body is not an object' };
  const stray = Object.keys(body).find((k) => k !== 'kind' && k !== 'key');
  if (stray) return { error: `"${stray}": the site writes a note's words and its link; send only kind and key` };
  const { kind, key } = body as Record<string, unknown>;
  if (typeof kind !== 'string' || !Object.hasOwn(NOTES, kind)) return { error: `kind: one of ${Object.keys(NOTES).join(', ')}` };
  const weeks = [noteKey(kind as NoteKind, now), noteKey(kind as NoteKind, now - WEEK)];
  if (typeof key !== 'string' || !weeks.includes(key)) return { error: `key: this week's (${weeks[0]}) or last week's (${weeks[1]})` };
  const { path, ...words } = NOTES[kind as NoteKind];
  return { note: { kind: 'note', key, ...words, click: SITE + path } };
}
