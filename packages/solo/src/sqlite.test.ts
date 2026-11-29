/**
 * The store on SQLite-in-WebAssembly keeps the promises the server's store makes.
 *
 * The server's economic code is written against `Store` and trusts four things
 * about it: a transaction fully applies or does not happen, transactions nest,
 * `changed()` reports the last statement's rows, and foreign keys hold. Those
 * are checked here against this driver. The server's own tests are also run on
 * it (`pnpm test` runs them a second time with this store in place of the
 * native one), which is the wider check; this file is the narrow one, plus the
 * part only this store has: handing the database over as bytes and coming
 * back from them.
 */

import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';

import { CURRENT_SCHEMA_VERSION } from '@marque/server/src/db/schema.ts';

import { openSqliteStore, type SqliteStore } from './sqlite.ts';

let SQL: SqlJsStatic;

beforeAll(async () => {
  SQL = await initSqlJs();
});

function fresh(): SqliteStore {
  return openSqliteStore(new SQL.Database());
}

/** A note in the `meta` table, which every schema version has. */
function note(store: SqliteStore, key: string, value: string): void {
  store.raw.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(key, value);
}

function read(store: SqliteStore, key: string): string | undefined {
  const row = store.raw.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

describe('the store on SQLite in WebAssembly', () => {
  it('brings an empty database up to the current schema', () => {
    const store = fresh();
    expect(read(store, 'schema_version')).toBe(String(CURRENT_SCHEMA_VERSION));

    // The tables are the server's: a query through its own schema runs.
    const tables = store.raw
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('accounts', 'pilots')`)
      .all();
    expect(tables).toHaveLength(2);
  });

  it('applies a transaction that returns, and reports its result', () => {
    const store = fresh();
    const answer = store.transaction(() => {
      note(store, 'a', '1');
      note(store, 'b', '2');
      return 'done';
    });
    expect(answer).toBe('done');
    expect(read(store, 'a')).toBe('1');
    expect(read(store, 'b')).toBe('2');
  });

  it('leaves nothing behind from a transaction that throws', () => {
    const store = fresh();
    expect(() =>
      store.transaction(() => {
        note(store, 'a', '1');
        throw new Error('refused');
      }),
    ).toThrow('refused');
    expect(read(store, 'a')).toBeUndefined();

    // And the store is usable afterwards: the failed transaction is closed.
    store.transaction(() => note(store, 'a', 'again'));
    expect(read(store, 'a')).toBe('again');
  });

  it('undoes a failed inner transaction and keeps the outer one', () => {
    const store = fresh();
    store.transaction(() => {
      note(store, 'outer', 'kept');
      expect(() =>
        store.transaction(() => {
          note(store, 'inner', 'lost');
          throw new Error('inner refused');
        }),
      ).toThrow('inner refused');
      note(store, 'after', 'kept');
    });
    expect(read(store, 'outer')).toBe('kept');
    expect(read(store, 'inner')).toBeUndefined();
    expect(read(store, 'after')).toBe('kept');
  });

  it('undoes the inner work too when the outer transaction fails', () => {
    const store = fresh();
    expect(() =>
      store.transaction(() => {
        store.transaction(() => note(store, 'inner', 'done'));
        throw new Error('outer refused');
      }),
    ).toThrow('outer refused');
    expect(read(store, 'inner')).toBeUndefined();
  });

  it('says when a transaction has been committed: once, for the outermost, and never for one undone', () => {
    let commits = 0;
    let depthSeenByListener: string | undefined;
    const store = openSqliteStore(new SQL.Database(), {
      onCommit: () => {
        commits += 1;
        // The listener may copy the database, which a store in the middle of
        // a transaction refuses. So it must be called from outside one.
        depthSeenByListener = store.bytes().length > 0 ? 'outside' : 'empty';
      },
    });
    // Opening migrates, which is itself a transaction, and is not announced:
    // nobody has the store yet.
    expect(commits).toBe(0);

    store.transaction(() => {
      note(store, 'outer', '1');
      store.transaction(() => note(store, 'inner', '2'));
    });
    expect(commits).toBe(1);
    expect(depthSeenByListener).toBe('outside');

    expect(() =>
      store.transaction(() => {
        note(store, 'undone', '3');
        throw new Error('refused');
      }),
    ).toThrow('refused');
    expect(commits).toBe(1);
  });

  it('still reports a transaction as done when the listener for it fails', () => {
    const store = openSqliteStore(new SQL.Database(), {
      onCommit: () => {
        throw new Error('the listener broke');
      },
    });
    const complaints: unknown[] = [];
    const original = console.error;
    console.error = (...said: unknown[]) => complaints.push(said);
    try {
      expect(store.transaction(() => {
        note(store, 'a', '1');
        return 'done';
      })).toBe('done');
    } finally {
      console.error = original;
    }
    expect(read(store, 'a')).toBe('1');
    expect(complaints).toHaveLength(1);
  });

  it('refuses a transaction that hands back a promise', () => {
    const store = fresh();
    expect(() =>
      store.transaction(() => {
        note(store, 'a', '1');
        return Promise.resolve();
      }),
    ).toThrow(/promise/);
    expect(read(store, 'a')).toBeUndefined();
  });

  it('reports how many rows the last statement changed', () => {
    const store = fresh();
    note(store, 'a', '1');
    note(store, 'b', '1');

    store.raw.prepare(`UPDATE meta SET value = '2' WHERE key IN ('a', 'b')`).run();
    expect(store.changed()).toBe(2);

    store.raw.prepare(`UPDATE meta SET value = '3' WHERE key = 'nobody'`).run();
    expect(store.changed()).toBe(0);
  });

  it('holds foreign keys, which SQLite leaves off unless a connection asks', () => {
    const store = fresh();
    // Two tables of the test's own, so that what is checked is the
    // connection's enforcement and not the shape of the game's schema.
    store.raw.exec(`
      CREATE TABLE owner (id TEXT PRIMARY KEY);
      CREATE TABLE owned (owner_id TEXT NOT NULL REFERENCES owner (id) ON DELETE CASCADE);
      INSERT INTO owner (id) VALUES ('kessler');
      INSERT INTO owned (owner_id) VALUES ('kessler');
    `);

    expect(() => store.raw.prepare(`INSERT INTO owned (owner_id) VALUES ('nobody')`).run()).toThrow(
      /FOREIGN KEY/,
    );

    // And the cascade the server relies on: a pilot's rows go with the account.
    store.raw.prepare(`DELETE FROM owner WHERE id = 'kessler'`).run();
    expect(store.raw.prepare('SELECT COUNT(*) AS n FROM owned').get()).toEqual({ n: 0 });
  });

  it('counts writes, so a save can tell whether there is anything new', () => {
    const store = fresh();
    const before = store.written();

    store.raw.prepare('SELECT COUNT(*) AS n FROM meta').get();
    expect(store.written()).toBe(before);

    note(store, 'a', '1');
    expect(store.written()).toBeGreaterThan(before);
  });

  it('comes back from its own bytes with everything it held', () => {
    const first = fresh();
    note(first, 'kept', 'across a reload');
    const bytes = first.bytes();
    first.close();

    // SQLite's file format begins with this text, so the bytes are a real
    // database file and could be opened by anything that reads one.
    expect(new TextDecoder().decode(bytes.subarray(0, 15))).toBe('SQLite format 3');

    const second = openSqliteStore(new SQL.Database(bytes));
    expect(read(second, 'kept')).toBe('across a reload');
    expect(read(second, 'schema_version')).toBe(String(CURRENT_SCHEMA_VERSION));
  });

  it('will not copy the database in the middle of a transaction', () => {
    const store = fresh();
    expect(() => store.transaction(() => store.bytes())).toThrow(/transaction/);
  });

  it('says it has no file to back up to', () => {
    expect(() => fresh().snapshot('anywhere')).toThrow(/no file/);
  });
});
