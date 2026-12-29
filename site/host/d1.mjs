// The database as the site's code calls it (Cloudflare's D1), over a file of SQLite on this machine. D1 is SQLite too, so every statement is the
// same one. A batch is one transaction, as there: when a statement fails, nothing of it stays.
//
// It has what the site uses, and no more: prepare, bind, first, all, run and batch. `meta.changes` is the rows that the statement itself changed.

const plain = (rows) => rows.map((row) => ({ ...row }));
const MOST_KEPT = 300;      // statements that are kept ready. The site has some hundreds, and a page asks for the same ones each time

/** The site numbers its parameters (?1, ?2) and gives the values in that order. Node 22.18, 22.19, and 24 before 24.8 cannot do that. They take a numbered one by
 *  its name, and then those of a bare ?, which stands for one more than the highest number before it. Answers what splits the values of `sql` so. */
export function split(sql) {
  const bare = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, ' '), numbers = new Set();
  let top = 0;
  for (const [, n] of bare.matchAll(/\?(\d*)/g)) { if (n) numbers.add(Number(n)); top = n ? Math.max(top, Number(n)) : top + 1; }
  if (!numbers.size) return (values) => values;
  return (values) => [Object.fromEntries([...numbers].map((n) => [`?${n}`, values[n - 1]])), ...values.filter((_, i) => !numbers.has(i + 1))];
}

const cannotCount = (db) => { try { db.prepare('SELECT ?1').get(1); return false; } catch { return true; } };

export function d1(db, byName = cannotCount(db)) {
  const kept = new Map();
  const ready = (sql) => {
    const its = kept.get(sql) ?? { st: db.prepare(sql), of: byName ? split(sql) : (values) => values };
    kept.delete(sql);
    kept.set(sql, its);      // the last one used stands last
    if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value);
    return its;
  };
  const counter = db.prepare('SELECT total_changes() AS total, changes() AS own, last_insert_rowid() AS last');

  const go = ({ sql, args }) => {
    const before = counter.get().total, began = performance.now(), { st, of } = ready(sql);
    const results = plain(st.all(...of(args.map((v) => (typeof v === 'boolean' ? Number(v) : v)))));
    const { total, own, last } = counter.get();
    return { success: true, results, meta: { changes: total === before ? 0 : own, last_row_id: last, duration: performance.now() - began } };
  };

  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...next) => statement(sql, next),
    run: async () => go({ sql, args }),
    all: async () => go({ sql, args }),
    first: async (column) => {
      const row = go({ sql, args }).results[0];
      if (!row) return null;
      if (column === undefined) return row;
      if (!Object.hasOwn(row, column)) throw new Error(`D1_ERROR: Column not found (${column})`);
      return row[column];
    },
  });

  return {
    prepare: (sql) => statement(sql),
    // IMMEDIATE: a batch that begins by reading and ends by writing holds the right to write from its start.
    batch: async (list) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const answers = list.map(go);
        db.exec('COMMIT');
        return answers;
      } catch (err) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
