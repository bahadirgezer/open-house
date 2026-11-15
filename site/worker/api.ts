// The run's side of the site: /api/*. A key opens it: the bearer token, compared in constant time.
// A session cookie means nothing here. Every read and write
// names its hunt (contract 2).

import { noteFor, pushWait } from './alarm.ts';
import type { Env } from './env.ts';
import { json, written } from './lib/html.ts';
import { passwordMatches } from './lib/session.ts';
import { statePlaces } from './lib/place.ts';
import { statePhotos } from './lib/prints.ts';
import { postSun, stateSun } from './lib/sun.ts';
import { MOST_READ, postReadings, stateReadings } from './lib/home-read.ts';
import { MOST, postRooms, stateRooms } from './lib/sun-read.ts';
import { claimOpportunities, INGEST_ROOM, MOST_HOMES, sendDue } from './push.ts';
import {
  actionsAfter, claimPush, ingest, knownHunt, pushSent, Refused, startRun, stateAnswers, stateCandidates, stateHome, stateHunts, stateInput, stateListings, stateMail,
  stateMeta, stateProperties, stateSkipped, type IngestBody,
} from './store.ts';

/** Who is asking, not only whether they may: the hunts a key reaches. The run's token reaches every
 *  hunt; a key of one hunt would reach that hunt alone. */
export interface Key { hunts: 'all' | string[] }

/** The key a request presents: the run's token is every hunt's; anything else is none. */
export async function apiKey(request: Request, env: Env): Promise<Key | null> {
  const header = request.headers.get('authorization') ?? '';
  const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!presented || !env.INGEST_TOKEN) return null;   // an empty token is never the right one, whatever the secret holds
  return (await passwordMatches(env.SESSION_SECRET, presented, env.INGEST_TOKEN)) ? { hunts: 'all' } : null;
}

/** Whether `key` may read and judge `hunt`. */
export function mayJudge(key: Key, hunt: string): boolean {
  return key.hunts === 'all' || key.hunts.includes(hunt);
}

const refuse = (status: number, error: string, extra: object = {}) => json({ error, ...extra }, status);
const MAX_BODY = 2_500_000;   // characters of one batch: room for a failing page and a few judge inputs

export async function handleApi(request: Request, env: Env, send: typeof fetch = fetch): Promise<Response> {
  const key = await apiKey(request, env);
  if (!key) return refuse(401, 'unauthorized');
  const url = new URL(request.url);

  try {
    if (url.pathname === '/api/ingest') {
      if (request.method !== 'POST') return refuse(405, 'method not allowed');
      // Measured before it is parsed: kept to the 10 ms of CPU the free plan gave a request.
      const raw = await request.text();
      if (raw.length > MAX_BODY) return refuse(413, 'batch too large', { max_characters: MAX_BODY });
      let body: IngestBody;
      try {
        body = JSON.parse(raw) as IngestBody;
      } catch {
        return refuse(400, 'the body is not JSON');
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return refuse(400, 'the body is not an object');
      const now = Date.now();
      const { counts, held, judged } = await ingest(env, key, body, now);
      // The opportunities a run made are claimed once its judges are done, and go out as one push (push.ts sendDue), at
      // night with the first send after 08:00: with the batch in which a collecting run says so, before the minutes it
      // spends on photos, addresses, places, sun and rooms; and with the batch that ends a run. Never batch by batch: a
      // run hands in its final calls five at a time, which would be a push every minute, and looking after every batch
      // for homes to tell of would be most of the rows read while a run judges. The batch is stored whatever ntfy does: a push
      // that fails here stays due, and goes out with the hourly cron, which also claims what a run that dies leaves.
      let pushed = 0;
      if (judged) {
        try {
          await claimOpportunities(env, now, MOST_HOMES);
          pushed = (await sendDue(env, now, INGEST_ROOM, send, { budgetMs: 1.5 * pushWait(env) })).sent;   // the run is waiting for this answer
        } catch (err) {
          console.error(err);
        }
      }
      return json({ ok: true, counts, pushed, held });
    }
    if (url.pathname === '/api/run/start') {
      if (request.method !== 'POST') return refuse(405, 'method not allowed');
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return refuse(400, 'the body is not JSON');
      }
      return json(await startRun(env, key, body, Date.now()));
    }
    if (url.pathname === '/api/sun' || url.pathname === '/api/readings' || url.pathname === '/api/rooms') {
      if (request.method !== 'POST') return refuse(405, 'method not allowed');
      const raw = await request.text();
      if (raw.length > MAX_BODY) return refuse(413, 'batch too large', { max_characters: MAX_BODY });
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return refuse(400, 'the body is not JSON');
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return refuse(400, 'the body is not an object');
      return json(await (url.pathname === '/api/sun' ? postSun : url.pathname === '/api/readings' ? postReadings : postRooms)(env, body as Record<string, unknown>, Date.now()));
    }
    if (url.pathname === '/api/state') {
      if (request.method !== 'GET') return refuse(405, 'method not allowed');
      const after = url.searchParams.get('after') ?? '';
      switch (url.searchParams.get('kind')) {
        case 'meta': return json(await stateMeta(env, Date.now()));
        // Every hunt the key may read: its members, guidance, search and numbers.
        case 'hunts': return json(await stateHunts(env, key));
        case 'listings': return json(await stateListings(env, after));
        case 'properties': return json(await stateProperties(env, key, after));
        case 'skipped': return json(await stateSkipped(env, after));
        case 'mail': return json(await stateMail(env));
        case 'places': return json(await statePlaces(env, after));
        // The homes whose sun is to be worked out, by the number of the run's sums.
        case 'sun': {
          const version = url.searchParams.get('version') ?? '';
          if (!/^[1-9]\d{0,3}$/.test(version)) return refuse(400, 'version must be the number of the sums');
          const region = url.searchParams.get('region');
          if (region !== null && region !== 'be-vl' && region !== 'be-bru') return refuse(400, 'region must be be-vl or be-bru');
          return json(await stateSun(env, Number(version), url.searchParams.get('id'), Date.now(), region));
        }
        // The homes whose photos and words are to be read once, for all that comes after: not yet by that edition of the reader, or with an ad or a photo more.
        case 'readings': {
          const [reader, most] = ['reader', 'most'].map((k) => url.searchParams.get(k) ?? '') as [string, string];
          if (!/^[0-9a-f]{12}$/.test(reader)) return refuse(400, 'reader must be the edition of the reader, 12 hex digits');
          if (!/^\d{1,2}$/.test(most) || Number(most) > MOST_READ) return refuse(400, `most must be 0 to ${MOST_READ} homes`);
          return written(await stateReadings(env, reader, Number(most), Date.now()));
        }
        // The homes whose rooms are to be put on the sides of their building: read, with sides by those sums, not yet looked at by that reader.
        case 'rooms': {
          const [version, reader, most] = ['version', 'reader', 'most'].map((k) => url.searchParams.get(k) ?? '') as [string, string, string];
          if (!/^[1-9]\d{0,3}$/.test(version)) return refuse(400, 'version must be the number of the sums');
          if (!/^[0-9a-f]{12}$/.test(reader)) return refuse(400, 'reader must be the version of the reader, 12 hex digits');
          if (!/^\d{1,2}$/.test(most) || Number(most) > MOST) return refuse(400, `most must be 0 to ${MOST} homes`);
          return written(await stateRooms(env, Number(version), reader, Number(most), Date.now()));
        }
        case 'photos': return json(await statePhotos(env, url.searchParams.getAll('key')));
        case 'candidates': return json(await stateCandidates(env));
        case 'preferences': case 'scope': return refuse(400, 'contract 2: read kind=hunts');
        // One home, for its judge in one hunt: that hunt's verdict, answers and notes; with `reading=1` what was read of its photos too.
        case 'home': {
          const hunt = await knownHunt(env, key, url.searchParams.get('hunt'));
          const home = await stateHome(env, hunt, url.searchParams.get('id') ?? '', url.searchParams.get('reading') === '1');
          return home ? json(home) : refuse(404, 'no such home');
        }
        // For `house eval`: a hunt's answers that stand, each with its verdict, and an input by its hash.
        case 'answers': return json(await stateAnswers(env, await knownHunt(env, key, url.searchParams.get('hunt')), after));
        case 'input': {
          const input = await stateInput(env, url.searchParams.get('hash') ?? '');
          return input ? json(input) : refuse(404, 'no such input');
        }
        default: return refuse(400, 'kind must be meta, hunts, listings, properties, skipped, mail, candidates, places, sun, readings, rooms, photos, home, answers or input');
      }
    }
    if (url.pathname === '/api/actions') {
      if (request.method !== 'GET') return refuse(405, 'method not allowed');
      const after = url.searchParams.get('after') ?? '0';
      if (!/^\d{1,15}$/.test(after)) return refuse(400, 'after must be the id of the last action read, or 0');
      return json(await actionsAfter(env, key, Number(after)));
    }
    if (url.pathname === '/api/notify') {
      if (request.method !== 'POST') return refuse(405, 'method not allowed');
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return refuse(400, 'the body is not JSON');
      }
      // A kind and a week, nothing else: the words and the link are the site's (alarm.ts NOTES).
      const now = Date.now();
      const asked = noteFor(body, now);
      if ('error' in asked) return refuse(400, asked.error);
      const claimed = await claimPush(env, asked.note, now);
      // Sent now if the owner's door takes it; if not it stays due, and the cron sends it. The same key again does
      // nothing. The pass sends the owner's alarms alone, and `sent` is whether the note itself went: a member's
      // group that failed is never the note's failure.
      await sendDue(env, now, INGEST_ROOM, send, { budgetMs: 1.5 * pushWait(env), alarmsOnly: true });
      return json({ ok: true, claimed, sent: await pushSent(env, asked.note.kind, asked.note.key) });
    }
    return refuse(404, 'not found');
  } catch (err) {
    if (err instanceof Refused) return refuse(err.status, err.message, err.extra);
    throw err;
  }
}
