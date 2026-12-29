// The site's own two timers (worker/push.ts HOURLY and MORNING), which Cloudflare keeps for a site there: by the clock in UTC, each minute once.
//
// Which minute was the last is written down before its job begins, so a restart in that same minute does not begin it again. A minute that passed
// while the site was off is made up for when it starts: the last one of each timer, and not every one that was missed.

const MINUTE = 60_000, DAY = 1440;

/** The minutes that `cron` names, as a test. It reads what the site has: a minute and an hour, each one number, several or any; and every day. */
export function named(cron) {
  const [minute, hour, ...days] = cron.split(' ');
  const field = (text) => { if (!/^(?:\*|\d+(?:,\d+)*)$/.test(text ?? '')) throw new Error(`this timer cannot be read: ${cron}`); return text === '*' ? null : new Set(text.split(',').map(Number)); };
  const [at, on] = [field(minute), field(hour)];
  if (days.join(' ') !== '* * *') throw new Error(`this timer cannot be read: ${cron}`);
  return (time) => { const d = new Date(time); return (!at || at.has(d.getUTCMinutes())) && (!on || on.has(d.getUTCHours())); };
}

/** The last minute of `cron` that has come at `now`. */
export function lastOf(cron, now) {
  const is = named(cron);
  for (let at = now - (now % MINUTE), n = 0; n < DAY; n++, at -= MINUTE) if (is(at)) return at;
  throw new Error(`this timer never comes: ${cron}`);
}

/** Starts `job(cron, time)` at each minute of each cron. `done` has the last minutes, and keeps them: get(cron) and set(cron, time). */
export function keep(crons, done, job, { clock = Date.now, every = 5000 } = {}) {
  let busy = null, stopped = false;
  const look = async () => {
    for (const cron of crons) {
      if (stopped) return;
      const now = clock(), at = lastOf(cron, now), was = done.get(cron);
      if (was !== undefined && at <= was && was - now < DAY * MINUTE) continue;      // one that lies further ahead was written by a clock that was wrong
      done.set(cron, at);
      if (was === undefined) continue;      // a new site: its first minute is still to come
      try { await job(cron, at); } catch (err) { console.error(err); }
    }
  };
  const tick = () => (busy ??= look().finally(() => { busy = null; }));
  const timer = setInterval(tick, every);
  return { tick, stop: async () => { stopped = true; clearInterval(timer); await busy; } };
}
