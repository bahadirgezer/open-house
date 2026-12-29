// Site E is read from its alert mails alone, so a run's Site E rows are the mails that came since
// the run before. Say it mails twice a day, early in the morning and in the afternoon, and the run
// is at 08:00 and 13:00: the run at 08:00 finds two mails and the one at 13:00 none. The first
// scheduled run then holds one mail, 8 rows. Set against the median of runs that came days apart,
// 62, that would look like a fault, and the hourly check would claim a push. Here are that run, the
// days after it, and the ways a mail source really fails.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cron, sourceReport } from './push.ts';
import { ntfyInbox, post, testDb } from './lib/testdb.ts';
import { ALARM } from './lib/site-address.ts';

const MIN = 60_000;

/** A time on the clocks in Brussels in November, an hour ahead of UTC, in a year that is past:
 *  ingest refuses a run that starts in the future. */
const at = (day: number, hour: number, minute = 0) => Date.UTC(2025, 10, day, hour - 1, minute);

/** Site E's row as the run sends it: `seen` the new listings its mails announce, no request made. */
const siteE = (over: object = {}) => ({ source: 'site-e', requests: 0, results: 8, parse_failures: 0, blocks: 0, outcome: 'ok',
  detail: '', seen: 8, read: 0, fill: {}, ...over });
const mail = (rows: number) => siteE({ results: rows, seen: rows });
/** The mailbox was read and every mail in it was read before. */
const NO_NEW_MAIL = siteE({ results: 0, seen: 0, detail: 'no new alert mail (8 listed in the mailbox, all read before)' });
/** Mails came, and none of them could be read. */
const UNREADABLE = siteE({ outcome: 'parse_error', parse_failures: 2, results: 0, seen: 0,
  detail: '1234567890123456789.html: no Site E listing links in this mail (campaign: alert)' });
/** The courier did not run: no mail was listed or saved. */
const NO_COURIER = siteE({ outcome: 'not_configured', results: 0, seen: 0, detail: 'no mail directory at out/mail' });

/** Site E's runs before there was a schedule: by hand, days apart. */
const BEFORE: [number, object][] = [
  [at(16, 20), siteE({ outcome: 'not_configured', results: 0, seen: 0, detail: 'no mail directory given' })],
  [at(17, 21), mail(30)],
  [at(20, 19), mail(66)],
  [at(21, 14), mail(72)],
  [at(25, 20), mail(58)],
];

/** Finished runs, one after another: each reports `row` for Site E, then the hourly check comes,
 *  17 minutes after the run started. */
function runner(env: any) {
  let n = 0;
  return async (started: number, row: object) => {
    const res = await post(env, '/api/ingest', { run: { id: `r_${++n}`, kind: 'normal', started, finished: started + 40 * MIN }, health: [row] });
    assert.equal(res.status, 200, await res.text());
    return cron(env, started + 17 * MIN);
  };
}
const siteEAt = async (env: any, now: number) => (await sourceReport(env, now)).sources.find((s) => s.source === 'site-e')!;

test('the first scheduled run, one mail and 8 rows, is no fault', async () => {
  const inbox = ntfyInbox();
  const { env, raw } = testDb();
  const run = runner(env);
  for (const [started, row] of BEFORE) await run(started, row);
  await run(at(26, 8), mail(8));
  assert.equal((await siteEAt(env, at(26, 9, 17))).problem, null);
  assert.deepEqual(raw.prepare(`SELECT key FROM pushes WHERE kind = 'source'`).all(), [], 'no push claimed');
  assert.deepEqual(inbox, []);
});

test('a week at 08:00 and 13:00 is no fault, though the run at 13:00 never finds a mail', async () => {
  const inbox = ntfyInbox();
  const { env } = testDb();
  const run = runner(env);
  for (const [started, row] of BEFORE) await run(started, row);
  await run(at(26, 8), mail(8));
  const said: string[] = [];
  const look = async (now: number) => { const z = await siteEAt(env, now); if (z.problem) said.push(`${new Date(now).toISOString()} ${z.problem}`); };
  const mornings = [15, 8, 2, 19, 12, 17, 10];   // two mails a morning, 1 to 10 listings a mail
  for (let d = 0; d < mornings.length; d++) {
    await run(at(26 + d, 13), NO_NEW_MAIL);
    await look(at(26 + d, 13, 17));
    await run(at(27 + d, 8), mail(mornings[d]!));
    await look(at(27 + d, 8, 17));
  }
  assert.deepEqual(said, []);
  assert.deepEqual(inbox, []);
});

test('Site E that stops mailing is said once five days of runs pass without a mail read, and only then', async () => {
  const inbox = ntfyInbox();
  const { env, raw } = testDb();
  const run = runner(env);
  await run(at(26, 8), mail(8));                                      // the last mail it read
  await run(at(26, 13), NO_NEW_MAIL);
  for (const day of [27, 28, 29, 30]) for (const hour of [8, 13]) await run(at(day, hour), NO_NEW_MAIL);   // two of them Christmas, say
  await run(at(31, 8), NO_NEW_MAIL);
  await cron(env, at(31, 12, 17));
  assert.equal((await siteEAt(env, at(31, 12, 17))).problem, null, 'more than five days by the clock, and the last run came before: the next may read one');
  assert.deepEqual(inbox, []);
  await run(at(31, 13), NO_NEW_MAIL);
  const z = await siteEAt(env, at(31, 13, 17));
  assert.match(z.problem ?? '', /no alert mail/i);
  assert.match(z.problem ?? '', /5 days/);
  assert.equal(z.outcome, 'ok', 'Health says Needs a look');
  assert.deepEqual(inbox.map((m) => m.title), [`${ALARM}Site E needs a look`]);
  await run(at(32, 8), NO_NEW_MAIL);
  assert.equal(inbox.length, 1, 'the same outage: no second push');
  await run(at(33, 8), mail(9));                                         // mail again
  assert.equal((await siteEAt(env, at(33, 8, 17))).problem, null);
  assert.deepEqual(raw.prepare(`SELECT key FROM pushes WHERE kind = 'source'`).all(), [], 'well again: the next outage pushes again');
});

test('Site E mails it cannot read are said after five days, though the run at 13:00 finds none between', async () => {
  const inbox = ntfyInbox();
  const { env } = testDb();
  const run = runner(env);
  await run(at(26, 8), mail(8));                                      // the last mail it read
  await run(at(26, 13), NO_NEW_MAIL);
  for (const day of [27, 28, 29, 30, 31]) {
    await run(at(day, 8), UNREADABLE);
    if (day < 31) await run(at(day, 13), NO_NEW_MAIL);
  }
  assert.deepEqual(inbox, [], 'no two failures in a row: the run at 13:00 had no mail to fail on');
  await run(at(31, 13), NO_NEW_MAIL);
  const z = await siteEAt(env, at(31, 13, 17));
  assert.match(z.problem ?? '', /no alert mail/i);
  assert.match(z.problem ?? '', /5 days/);
  assert.equal(z.last_ok, at(26, 8), 'Health: not working since the last mail it read, not since a run that found none');
  assert.deepEqual(inbox.map((m) => m.title), [`${ALARM}Site E needs a look`]);
});

test('a run that found no new mail does not make Site E well again, so one outage pushes once', async () => {
  const inbox = ntfyInbox();
  const { env } = testDb();
  const run = runner(env);
  await run(at(26, 8), mail(8));                                      // the last mail it read
  await run(at(26, 13), NO_NEW_MAIL);
  await run(at(27, 8), NO_COURIER);
  await run(at(27, 13), UNREADABLE);                                     // the two mails came, and could not be read
  assert.deepEqual(inbox.map((m) => m.message), [`It ended "parse_error" two runs running: ${UNREADABLE.detail}`]);
  await run(at(28, 8), UNREADABLE);
  await run(at(28, 13), NO_NEW_MAIL);                                    // it read nothing, so nothing says it is well
  await run(at(31, 13), UNREADABLE);                                     // and five days without a mail read
  assert.equal((await siteEAt(env, at(31, 13, 17))).problem, 'No alert mail from it was read for 5 days.');
  assert.equal(inbox.length, 1, 'one outage, one push');
});
