// Sign-in codes: six digits drawn without bias, kept only as a keyed hash of the address and the code, good once,
// for 15 minutes, and ended by 5 wrong tries; asking again replaces it. The limits count per
// address, per network (one IPv4 address, or one IPv6 /64) and for the site, and every address is
// counted and answered alike, whether anyone holds it or not: only the mail differs, and it goes
// out after the reply.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { seedHunt, seedPerson, T0, testDb } from './lib/testdb.ts';
import { askCode, checkCode, networkOf, normalEmail, tryPassword } from './people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'mom@example.com';
const NET = '203.0.113.7';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
type Asked = Awaited<ReturnType<typeof askCode>>;

/** Mom, in a hunt the owner added her to. */
function seeded() {
  const made = testDb();
  seedPerson(made.raw, { id: MOM, email: MOMS, name: 'Mom' });
  seedHunt(made.raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [[MOM, true, 1]] });
  return made;
}
const codeOf = (a: Asked): string => {
  assert.ok(typeof a === 'object', `a code was mailed: ${JSON.stringify(a)}`);
  return a.mail.code;
};
const other = (code: string) => (code === '000000' ? '000001' : '000000');
const keys = (raw: DatabaseSync) => raw.prepare(`SELECT key FROM limits ORDER BY key, at`).all().map((r) => (r as { key: string }).key);

test('a code works once, for 15 minutes, and 5 wrong tries end it', async () => {
  const { env } = seeded();
  const first = await askCode(env, MOMS, NET, T0);
  assert.ok(typeof first === 'object');
  assert.match(first.mail.code, /^\d{6}$/);
  assert.deepEqual({ ...first.mail, code: '' }, { to: MOMS, code: '', hunts: [{ hunt: 'Mom & Dad', inviter: 'Lena' }] });
  assert.equal(await checkCode(env, MOMS, first.mail.code, NET, T0 + 15 * MIN + 1), 'expired');
  // Five wrong tries end a code, the right one after them included; after four, the right one works.
  const second = codeOf(await askCode(env, MOMS, NET, T0 + 16 * MIN));
  for (let i = 0; i < 5; i++) assert.equal(await checkCode(env, MOMS, other(second), NET, T0 + 17 * MIN), 'wrong');
  assert.equal(await checkCode(env, MOMS, second, NET, T0 + 17 * MIN), 'wrong');
  const third = codeOf(await askCode(env, MOMS, NET, T0 + 18 * MIN));
  for (let i = 0; i < 4; i++) assert.equal(await checkCode(env, MOMS, other(third), NET, T0 + 19 * MIN), 'wrong');
  assert.deepEqual(await checkCode(env, MOMS, third, NET, T0 + 19 * MIN), { person: MOM });
  assert.equal(await checkCode(env, MOMS, third, NET, T0 + 19 * MIN), 'expired', 'once');
});

test('a new code ends the old one; two quick asks leave only the newest working', async () => {
  const { env, raw } = seeded();
  let a = codeOf(await askCode(env, MOMS, NET, T0));
  let b = codeOf(await askCode(env, MOMS, NET, T0 + 1));
  while (a === b) { a = b; b = codeOf(await askCode(env, MOMS, NET, T0 + 2)); }   // one in a million: ask until two differ
  assert.equal(await checkCode(env, MOMS, a, NET, T0 + 3), 'wrong', 'the older code is over');
  assert.deepEqual(await checkCode(env, MOMS, b, NET, T0 + 4), { person: MOM });
  assert.ok(keys(raw).filter((k) => k === `code:addr:${MOMS}`).length >= 2, 'each ask counted');
});

test('limits: 3 codes in 15 minutes and 10 a day an address; 10 asks an hour and 30 wrong codes an hour a network; 50 mails a day', async () => {
  const net = (i: number) => `198.51.100.${i}`;
  {  // an address: 3 in 15 minutes, 10 a day, whichever network asks
    const { env } = seeded();
    for (let i = 0; i < 3; i++) codeOf(await askCode(env, MOMS, net(i), T0 + i));
    assert.equal(await askCode(env, MOMS, net(3), T0 + 3), 'wait', 'a fourth in 15 minutes');
    let n = 3;
    for (const at of [16, 32, 48]) for (let i = 0; i < 3 && n < 10; i++, n++) codeOf(await askCode(env, MOMS, net(10 + n), T0 + at * MIN + i));
    assert.equal(await askCode(env, MOMS, net(30), T0 + 64 * MIN), 'wait', 'an eleventh in a day');
    codeOf(await askCode(env, MOMS, net(31), T0 + DAY + 1));
  }
  {  // a network: 10 asks an hour, for any addresses, held or not
    const { env } = seeded();
    for (let i = 0; i < 10; i++) assert.equal(await askCode(env, `a${i}@example.com`, NET, T0 + i), 'quiet');
    assert.equal(await askCode(env, MOMS, NET, T0 + 10), 'wait', 'an eleventh ask in an hour');
    codeOf(await askCode(env, MOMS, NET, T0 + HOUR + 10));
  }
  {  // a network: 30 wrong codes an hour, then even a right one waits
    const { env } = seeded();
    const right = codeOf(await askCode(env, MOMS, net(1), T0));
    for (let i = 0; i < 6; i++) await askCode(env, `w${i}@example.com`, net(2 + i), T0);
    for (let i = 0; i < 30; i++) assert.equal(await checkCode(env, `w${i % 6}@example.com`, '123456', NET, T0 + 1), 'wrong');
    assert.equal(await checkCode(env, MOMS, right, NET, T0 + 2), 'wait', 'a 31st code from that network in an hour');
    assert.deepEqual(await checkCode(env, MOMS, right, net(9), T0 + 3), { person: MOM }, 'from another network it works');
  }
  {  // the site: 50 code mails a day; then every address waits alike
    const { env, raw } = seeded();
    const people = Array.from({ length: 51 }, (_, i) => `u_many${String(i).padStart(6, '0')}`);
    people.forEach((id, i) => seedPerson(raw, { id, email: `m${i}@example.com`, name: `M${i}` }));
    seedHunt(raw, { id: 'h_many000000', name: 'Many', members: people.map((id) => [id, true, 1] as [string, boolean, number]) });
    for (let i = 0; i < 50; i++) codeOf(await askCode(env, `m${i}@example.com`, net(i), T0 + i));
    assert.equal(await askCode(env, 'm50@example.com', net(50), T0 + 50), 'wait', 'a 51st mail in a day');
    assert.equal(await askCode(env, 'nobody@example.com', net(51), T0 + 51), 'wait', 'and an address nobody holds is told the same');
  }
});

// Each limit is counted in the same batch that checks it, so asks and tries sent at the same
// moment can't all read the count before any of them adds to it.
test('the limits hold for asks and tries sent at the same moment', async () => {
  const many = (raw: DatabaseSync, n: number) => {
    const people = Array.from({ length: n }, (_, i) => `u_many${String(i).padStart(6, '0')}`);
    people.forEach((id, i) => seedPerson(raw, { id, email: `m${i}@example.com`, name: `M${i}` }));
    seedHunt(raw, { id: 'h_many000000', name: 'Many', members: people.map((id) => [id, true, 1] as [string, boolean, number]) });
  };
  const mailed = (got: Asked[]) => got.filter((g) => typeof g === 'object').length;
  const waits = (got: unknown[]) => got.filter((g) => g === 'wait').length;
  {  // one address, from 20 networks at once: 3 codes
    const { env } = seeded();
    const got = await Promise.all(Array.from({ length: 20 }, (_, i) => askCode(env, MOMS, `198.51.100.${i}`, T0)));
    assert.deepEqual([mailed(got), waits(got)], [3, 17]);
  }
  {  // one network, for 60 addresses someone holds, at once: 10 asks
    const { env, raw } = seeded();
    many(raw, 60);
    const got = await Promise.all(Array.from({ length: 60 }, (_, i) => askCode(env, `m${i}@example.com`, NET, T0)));
    assert.deepEqual([mailed(got), waits(got)], [10, 50]);
  }
  {  // 60 networks, for 60 addresses someone holds, at once: the site's 50 mails a day
    const { env, raw } = seeded();
    many(raw, 60);
    const got = await Promise.all(Array.from({ length: 60 }, (_, i) => askCode(env, `m${i}@example.com`, `198.51.100.${i}`, T0)));
    assert.deepEqual([mailed(got), waits(got)], [50, 10]);
    assert.equal(keys(raw).filter((k) => k === 'mail:site').length, 50);
  }
  {  // one network, 60 wrong codes at once: 30 compared, the rest wait
    const { env } = seeded();
    assert.equal(await askCode(env, 'nobody@example.com', '198.51.100.1', T0), 'quiet');
    const got = await Promise.all(Array.from({ length: 60 }, () => checkCode(env, 'nobody@example.com', '123456', NET, T0 + 1)));
    assert.deepEqual([got.filter((g) => g === 'wrong').length, waits(got)], [30, 30]);
  }
  {  // one network, 60 wrong passwords at once: 30 compared, the rest wait
    const { env } = seeded();
    let compared = 0;
    const got = await Promise.all(Array.from({ length: 60 }, () => tryPassword(env, NET, T0, async () => { compared++; return false; })));
    assert.deepEqual([compared, waits(got)], [30, 30]);
  }
});

test('an ask past a limit leaves the code mailed last working, and a try past the network\'s limit takes none of its tries', async () => {
  const { env } = seeded();
  let code = '';
  for (let i = 0; i < 3; i++) code = codeOf(await askCode(env, MOMS, `198.51.100.${i}`, T0 + i));
  assert.equal(await askCode(env, MOMS, '198.51.100.3', T0 + 3), 'wait');
  for (let i = 0; i < 30; i++) assert.notEqual(await checkCode(env, 'nobody@example.com', '123456', NET, T0 + 4), 'wait');
  for (let i = 0; i < 5; i++) assert.equal(await checkCode(env, MOMS, code, NET, T0 + 5), 'wait');
  assert.deepEqual(await checkCode(env, MOMS, code, '192.0.2.9', T0 + 6), { person: MOM }, 'the code mailed last, with its tries');
});

test('a right code, or the right password, is no wrong try', async () => {
  const { env } = seeded();
  const code = codeOf(await askCode(env, MOMS, '198.51.100.1', T0));
  for (let i = 0; i < 29; i++) assert.notEqual(await checkCode(env, 'nobody@example.com', '123456', NET, T0 + 1), 'wait');
  assert.deepEqual(await checkCode(env, MOMS, code, NET, T0 + 2), { person: MOM });
  assert.equal(await tryPassword(env, NET, T0 + 3, async () => true), 'ok');
  assert.notEqual(await checkCode(env, 'nobody@example.com', '123456', NET, T0 + 4), 'wait', 'the 30th wrong try');
  assert.equal(await tryPassword(env, NET, T0 + 5, async () => true), 'wait', 'then even the right password waits');
});

// What a check costs must not say who is invited either: the same calls, in batches of the same
// statements, whether anyone holds the address or not.
test('an ask, and a wrong code, cost an invited address what they cost any other', async () => {
  const { env, calls } = seeded();
  const db = env.DB as unknown as { batch: (l: unknown[]) => Promise<unknown> };
  const batch = db.batch.bind(db);
  const sizes: number[] = [];
  db.batch = async (l) => { sizes.push(l.length); return batch(l); };
  const cost = async (f: () => Promise<unknown>) => { calls(); sizes.length = 0; await f(); return { calls: calls(), batches: [...sizes] }; };
  let code = '';
  const ask = [await cost(async () => { code = codeOf(await askCode(env, MOMS, '198.51.100.1', T0)); }), await cost(() => askCode(env, 'nobody@example.com', '198.51.100.2', T0))];
  assert.deepEqual(ask[0], ask[1], 'an ask');
  const wrong = [await cost(() => checkCode(env, MOMS, other(code), '198.51.100.3', T0 + MIN)), await cost(() => checkCode(env, 'nobody@example.com', other(code), '198.51.100.4', T0 + MIN))];
  assert.deepEqual(wrong[0], wrong[1], 'a wrong code');
});

// An address's code row outlives its person's place in a hunt, and a code's use: a wrong code is
// answered from when the address was asked for alone, so nothing left of a code tells who was invited.
test('a person removed, or in no hunt, answers a wrong code as an address nobody holds, whatever is left of their code', async () => {
  for (const out of [`UPDATE people SET removed_at = 1 WHERE id = '${MOM}'`, `UPDATE members SET removed_at = 1 WHERE person_id = '${MOM}'`]) {
    for (const left of ['run out', 'used']) {
      const { env, raw } = seeded();
      // Her code from while she was in a hunt: an hour old, or used a minute ago.
      const at = left === 'run out' ? T0 - HOUR : T0 - MIN;
      const code = codeOf(await askCode(env, MOMS, '192.0.2.1', at));
      assert.equal(await askCode(env, 'nobody@example.com', '192.0.2.2', at), 'quiet');
      if (left === 'used') assert.deepEqual(await checkCode(env, MOMS, code, '192.0.2.3', at + 1), { person: MOM });
      raw.exec(out);
      for (const [i, who] of [MOMS, 'nobody@example.com'].entries()) assert.equal(await askCode(env, who, `198.51.100.${i}`, T0), 'quiet');
      const said = [await checkCode(env, MOMS, other(code), NET, T0 + MIN), await checkCode(env, 'nobody@example.com', other(code), NET, T0 + MIN)];
      assert.deepEqual(said, ['wrong', 'wrong'], `${left}; ${out}`);
    }
  }
});

test('a code used, or ended by five tries, answers a wrong code as an address nobody holds, asked at the same moments', async () => {
  for (const left of ['used', 'five tries']) {
    const { env } = seeded();
    const code = codeOf(await askCode(env, MOMS, '192.0.2.1', T0));
    assert.equal(await askCode(env, 'nobody@example.com', '192.0.2.2', T0), 'quiet');
    if (left === 'used') assert.deepEqual(await checkCode(env, MOMS, code, '192.0.2.3', T0 + 1), { person: MOM });
    else for (let i = 0; i < 5; i++) assert.equal(await checkCode(env, MOMS, other(code), '192.0.2.3', T0 + 1), 'wrong');
    for (const at of [T0 + MIN, T0 + 16 * MIN]) {
      const said = [await checkCode(env, MOMS, other(code), NET, at), await checkCode(env, 'nobody@example.com', other(code), NET, at)];
      assert.equal(said[0], said[1], `${left}, ${(at - T0) / MIN} minutes after`);
    }
  }
});

test('an address nobody holds is quiet, counts toward the network\'s limit, and later answers as any address does', async () => {
  const { env, raw } = seeded();
  assert.equal(await askCode(env, 'nobody@example.com', NET, T0), 'quiet');
  assert.deepEqual(keys(raw), ['code:addr:nobody@example.com', `code:net:${NET}`]);
  for (const [who, asked] of [['nobody@example.com', T0], [MOMS, T0 + 1]] as const) {
    if (who === MOMS) codeOf(await askCode(env, MOMS, NET, asked));
    const guess = '123456';
    assert.equal(await checkCode(env, who, guess, NET, asked + MIN), 'wrong', `${who}: a wrong code`);
    assert.equal(await checkCode(env, who, guess, NET, asked + 16 * MIN), 'expired', `${who}: after 15 minutes`);
  }
  // Removed, or in no hunt: as nobody.
  seedPerson(raw, { id: 'u_dad0000000', email: 'dad@example.com', name: 'Dad' });
  assert.equal(await askCode(env, 'dad@example.com', '192.0.2.1', T0), 'quiet', 'in no hunt');
  raw.prepare(`UPDATE people SET removed_at = 1 WHERE id = ?`).run(MOM);
  assert.equal(await askCode(env, MOMS, '192.0.2.2', T0 + 20 * MIN), 'quiet', 'removed');
});

test('a person removed, or taken out of every hunt, after asking is not signed in by the code', async () => {
  for (const out of [`UPDATE members SET removed_at = 1 WHERE person_id = '${MOM}'`, `UPDATE people SET removed_at = 1 WHERE id = '${MOM}'`]) {
    const { env, raw } = seeded();
    const code = codeOf(await askCode(env, MOMS, NET, T0));
    raw.exec(out);
    assert.equal(await checkCode(env, MOMS, code, NET, T0 + 1), 'wrong', out);
  }
});

test('the code is kept only as a keyed hash of the address and the code', async () => {
  const { env, raw } = seeded();
  const code = codeOf(await askCode(env, MOMS, NET, T0));
  const row = raw.prepare(`SELECT hash FROM codes WHERE email = ?`).get(MOMS) as { hash: string };
  assert.match(row.hash, /^[0-9a-f]{64}$/);
  assert.ok(!row.hash.includes(code));
  raw.prepare(`UPDATE people SET email = 'mum@example.com' WHERE id = ?`).run(MOM);
  raw.prepare(`INSERT INTO codes (email, hash, at) VALUES ('mum@example.com', ?, ?)`).run(row.hash, T0);
  raw.prepare(`INSERT INTO limits (key, at) VALUES ('code:addr:mum@example.com', ?)`).run(T0);   // as the ask that wrote it counts it
  assert.equal(await checkCode(env, 'mum@example.com', code, NET, T0 + 1), 'wrong', 'the same code, under another address, is another hash');
});

test('every ask sweeps the counts older than a day', async () => {
  const { env, raw } = seeded();
  raw.prepare(`INSERT INTO limits (key, at) VALUES ('code:net:192.0.2.9', ?), ('mail:site', ?)`).run(T0 - DAY - 1, T0 - HOUR);
  assert.equal(await askCode(env, 'nobody@example.com', NET, T0), 'quiet');
  assert.deepEqual(keys(raw), ['code:addr:nobody@example.com', `code:net:${NET}`, 'mail:site']);
});

test('six digits, drawn without bias: a draw at or above 4,294,000,000 is drawn again', async (t) => {
  const { env } = seeded();
  const draws = [4_294_000_000, 4_294_967_295, 123];
  t.mock.method(globalThis.crypto, 'getRandomValues', (a: Uint32Array) => { a[0] = draws.shift()!; return a; });
  assert.equal(codeOf(await askCode(env, MOMS, NET, T0)), '000123');
  assert.deepEqual(draws, []);
});

test('"  Mom@Example.COM " is mom@example.com, and not an address is none', async () => {
  assert.equal(normalEmail('  Mom@Example.COM '), 'mom@example.com');
  for (const no of ['', 'mom', 'mom@', '@example.com', 'mom@example', 'm om@example.com', 'mom@@example.com', `${'a'.repeat(250)}@example.com`]) {
    assert.equal(normalEmail(no), null, JSON.stringify(no));
  }
  const { env } = seeded();
  assert.deepEqual(await checkCode(env, '  Mom@Example.COM ', codeOf(await askCode(env, '  Mom@Example.COM ', NET, T0)), NET, T0 + 1), { person: MOM },
    'the same person, under the same limits');
});

test('IPv6 is limited by its /64, IPv4 by its address', () => {
  assert.equal(networkOf('2001:db8:1:2:aaaa::1'), networkOf('2001:db8:1:2:bbbb::9'));
  assert.equal(networkOf('2001:DB8:1:2::1'), networkOf('2001:0db8:0001:0002:ffff:ffff:ffff:ffff'));
  assert.notEqual(networkOf('2001:db8:1:2::1'), networkOf('2001:db8:1:3::1'));
  assert.equal(networkOf('2001:db8::1'), networkOf('2001:db8:0:0:1::'));
  assert.equal(networkOf('203.0.113.7'), '203.0.113.7');
  assert.equal(networkOf('::ffff:203.0.113.7'), '203.0.113.7', 'an IPv4 address written as IPv6');
  assert.notEqual(networkOf('203.0.113.7'), networkOf('203.0.113.8'));
});
