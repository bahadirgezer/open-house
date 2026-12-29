// The site's two timers (timers.mjs), by a clock that a test moves.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../worker/lib/text-modules.mjs';
import { keep, lastOf, named } from './timers.mjs';

const { HOURLY, MORNING } = await import('../worker/push.ts');
const at = (text) => Date.parse(`2026-12-${text}Z`), said = (time) => new Date(time).toISOString().slice(8, 16);

/** The timers as they run, with what was started. `move` sets the clock and looks, as they do by themselves every few seconds. */
function started(done, now, job = async () => {}) {
  const jobs = [], its = keep([HOURLY, MORNING], done, async (cron, time) => { jobs.push(`${cron === MORNING ? 'morning' : 'hourly'} ${said(time)}`); await job(cron, time); }, { clock: () => now, every: 1e6 });
  return { jobs, move: async (text) => { now = at(text); await its.tick(); }, stop: its.stop };
}
const notes = () => { const all = new Map(); return { get: (cron) => all.get(cron), set: (cron, time) => void all.set(cron, time) }; };

test('it knows the minutes of the site’s own two timers, in UTC', () => {
  assert.deepEqual([HOURLY, MORNING], ['17 * * * *', '0 6,7 * * *'], 'and of no others');
  assert.equal(said(lastOf(HOURLY, at('29T10:16:59'))), '29T09:17');
  assert.equal(said(lastOf(HOURLY, at('29T10:17:00'))), '29T10:17');
  assert.equal(said(lastOf(MORNING, at('29T05:59:59'))), '28T07:00');
  assert.equal(said(lastOf(MORNING, at('29T06:30:00'))), '29T06:00');
  for (const strange of ['17 * * * 1', '*/5 * * * *', '17 *', '1-5 * * * *', 'x * * * *']) assert.throws(() => named(strange), /cannot be read/, strange);
});

test('each minute comes once, however often it looks, and a new site waits for its first one', async () => {
  const its = started(notes(), at('29T05:50:00'));
  for (const time of ['29T05:50:00', '29T05:59:55', '29T06:00:00', '29T06:00:05', '29T06:00:55', '29T06:17:02', '29T06:17:07', '29T07:00:01', '29T07:16:59', '29T07:17:01']) await its.move(time);
  assert.deepEqual(its.jobs, ['morning 29T06:00', 'hourly 29T06:17', 'morning 29T07:00', 'hourly 29T07:17']);
  await its.stop();
});

test('started again in the same minute it does not begin it again; what passed while it was off comes once', async () => {
  const kept = notes(), first = started(kept, at('29T09:00:00'));
  await first.move('29T09:00:00');
  await first.move('29T09:17:03');
  await first.stop();
  const again = started(kept, at('29T09:17:20'));
  await again.move('29T09:17:20');
  await again.move('29T09:40:00');
  assert.deepEqual([first.jobs, again.jobs], [['hourly 29T09:17'], []]);
  await again.stop();
  const later = started(kept, at('31T12:00:00'));      // two days on: the last of each, and not the fifty of the days between
  await later.move('31T12:00:00');
  await later.move('31T12:00:05');
  assert.deepEqual(later.jobs, ['hourly 31T11:17', 'morning 31T07:00']);
  await later.stop();
});

test('a job that fails is logged and the next one comes; one that takes long is not begun twice', async () => {
  const log = console.error, logged = [];
  console.error = (err) => { if (err instanceof Error) logged.push(err.message); };      // Node says things of itself there too
  try {
    let end;
    const its = started(notes(), at('29T10:00:00'), (_, time) => (said(time) === '29T10:17' ? Promise.reject(new Error('not sent')) : new Promise((done) => { end = done; })));
    await its.move('29T10:00:00');
    await its.move('29T10:17:01');
    const slow = its.move('29T11:17:01'), meanwhile = its.move('29T11:17:06');
    await new Promise((done) => setImmediate(done));
    let stopped = false;
    const stop = its.stop().then(() => { stopped = true; });
    await new Promise((done) => setImmediate(done));
    assert.equal(stopped, false, 'a stop waits for the job under way');
    end();
    await Promise.all([slow, meanwhile, stop]);
    assert.deepEqual([its.jobs, logged], [['hourly 29T10:17', 'hourly 29T11:17'], ['not sent']]);
  } finally { console.error = log; }
});

test('a clock that was wrong does not silence it for good', async () => {
  const kept = notes(), its = started(kept, at('29T10:20:00'));
  kept.set(HOURLY, Date.parse('2031-01-01T00:17Z'));
  kept.set(MORNING, at('29T07:00:00'));
  await its.move('29T10:20:00');
  await its.move('29T11:17:00');
  assert.deepEqual(its.jobs, ['hourly 29T10:17', 'hourly 29T11:17']);
  await its.stop();
});
