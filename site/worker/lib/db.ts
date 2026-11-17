// The database counts every call against what one request may make (50 on the free plan), and
// a batch is one call however many statements it holds. So a page that needs several things
// asks for them together. budget.test.ts holds every request under the limit.

type Row = Record<string, unknown>;

/** Several reads in one call. Each statement's rows come back in the order asked. */
export async function many(db: D1Database, statements: D1PreparedStatement[]): Promise<Row[][]> {
  if (!statements.length) return [];
  return (await db.batch<Row>(statements)).map((answer) => answer.results ?? []);
}

/** The database, with one difference: reads asked for in the same moment go to it as one call.
 *
 *  A page asks for many things at once (`Promise.all`). Each used to be a call of its own, 30 to
 *  40 a page; together they are a handful, which is also that many fewer trips to the database.
 *  Reads only: a statement that starts with SELECT, or with WITH and changes nothing. They run
 *  in the order asked, inside one transaction, so they all see the same rows. A write is never
 *  mixed in, and everything still reaches the database in the order it was asked: a write first
 *  sends the reads asked before it, so a read asked before a write sees the rows as they were.
 *  A read that fails fails for every read asked with it.
 *
 *  Two writes ride along with the reads: a number kept for later (lib/cache.ts, the table
 *  `cached`), and his open of a home (`opens`, store.ts huntsMarks). Neither is anything a read
 *  asked before it waits on, so each goes with whatever is asked in the same moment, in the order
 *  asked, instead of costing a call of its own: what he has read is read before his open, and the
 *  counters after it, in that one call.
 *
 *  For the pages and his taps. The run's messages and the hourly job use the database as it is. */
export function together(db: D1Database): D1Database {
  type Waiting = { statement: D1PreparedStatement; first: boolean; resolve: (value: unknown) => void; reject: (reason: unknown) => void };
  let waiting: Waiting[] = [];
  const plain = new WeakMap<object, D1PreparedStatement>();   // the database's own statement behind each of ours
  // A WITH may open a write (WITH … INSERT, UPDATE, DELETE): that is a write. The words are
  // looked for anywhere, so a read that only names one of them is sent alone, which costs a
  // call and harms nothing.
  const reads = (sql: string) => /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(RETURNING|INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
  const kept = (sql: string) => /^\s*INSERT INTO (cached|opens)\b/.test(sql);

  const send = async () => {
    const asked = waiting;
    waiting = [];
    if (!asked.length) return;   // a write sent them already
    try {
      if (asked.length === 1) {
        const one = asked[0]!;
        one.resolve(one.first ? await one.statement.first() : await one.statement.all());
        return;
      }
      const answers = await db.batch<Row>(asked.map((a) => a.statement));
      asked.forEach((a, i) => a.resolve(a.first ? (answers[i]!.results?.[0] ?? null) : answers[i]));
    } catch (err) {
      for (const a of asked) a.reject(err);
    }
  };
  const ask = (statement: D1PreparedStatement, first: boolean) => new Promise<unknown>((resolve, reject) => {
    waiting.push({ statement, first, resolve, reject });
    if (waiting.length === 1) queueMicrotask(send);   // after everything asked in this moment has been asked
  });

  /** What goes straight to the database and may change it: the reads asked before it go first. */
  const now = <T>(go: () => T): T => {
    void send();
    return go();
  };

  const ours = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const read = reads(sql);
    const rides = kept(sql);
    const made = {
      bind: (...values: unknown[]) => ours(statement.bind(...values), sql),
      first: (column?: string) => (read && column === undefined ? ask(statement, true)
        : read ? statement.first(column as string)
        : now(() => (column === undefined ? statement.first() : statement.first(column)))),
      all: () => (read ? ask(statement, false) : now(() => statement.all())),
      run: () => (rides ? ask(statement, false) : now(() => statement.run())),
      raw: (...options: unknown[]) => (statement.raw as (...o: unknown[]) => unknown)(...options),
    } as unknown as D1PreparedStatement;
    plain.set(made, statement);
    return made;
  };
  return {
    prepare: (sql: string) => ours(db.prepare(sql), sql),
    batch: (statements: D1PreparedStatement[]) => now(() => db.batch(statements.map((s) => plain.get(s) ?? s))),
    exec: (sql: string) => now(() => db.exec(sql)),
  } as unknown as D1Database;
}
