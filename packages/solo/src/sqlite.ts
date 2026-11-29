/**
 * The server's database, on SQLite compiled to WebAssembly.
 *
 * The server proper keeps its world in a SQLite file through better-sqlite3,
 * which is native code and cannot run in a browser. This is the same `Store`
 * (`packages/server/src/db/store.ts`) on sql.js: the same SQLite, compiled to
 * WebAssembly, holding the database in memory. The schema, the migrations and
 * every query are the server's own, unchanged.
 *
 * A database in memory is gone when the page closes, so the store can hand
 * over its contents as bytes (`bytes()`), in SQLite's own file format, for
 * whoever owns it to keep. In the browser that is the worker, which writes
 * them to IndexedDB (`worker/saved.ts`).
 *
 * Nothing here needs a browser: the tests run it in Node.
 */

import { drizzle } from 'drizzle-orm/sql-js';
import type { BindParams, Database } from 'sql.js';

import {
  migrate,
  schema,
  type Db,
  type RawDatabase,
  type RawStatement,
  type Store,
} from '@marque/server/src/db/store.ts';

export interface SqliteStore extends Store {
  /** The whole database, as SQLite would write it to a file. */
  bytes(): Uint8Array;
  /**
   * A number that changes whenever a row is written.
   *
   * Compare it with the value from the last save to learn whether there is
   * anything new to save, without reading the database to find out.
   */
  written(): number;
}

/**
 * The name every nested transaction's savepoint is given.
 *
 * One name is enough: SQLite keeps savepoints on a stack and `ROLLBACK TO`
 * and `RELEASE` act on the most recent one of that name.
 */
const SAVEPOINT = 'nested';

export interface SqliteStoreOptions {
  /**
   * Called each time a transaction has been committed, from outside any
   * transaction. Every economic action is one transaction, so this is the
   * moment something worth keeping has just happened.
   */
  readonly onCommit?: () => void;
}

/** Wrap an open sql.js database as the server's store, migrated to the current schema. */
export function openSqliteStore(database: Database, options: SqliteStoreOptions = {}): SqliteStore {
  // Off by default in SQLite, and per connection. The server relies on it: a
  // pilot's rows go when their account does.
  database.run('PRAGMA foreign_keys = ON');

  const raw: RawDatabase = {
    prepare: (sql) => statement(database, sql),
    exec: (sql) => database.exec(sql),
  };

  /** How many transactions deep the caller is. Zero is outside any. */
  let depth = 0;
  /** Set when an outermost transaction has just committed and nobody has been told yet. */
  let committed = false;
  /** False while the store is still being opened. */
  let open = false;

  const transaction = <T>(run: () => T): T => {
    const outermost = depth === 0;
    database.run(outermost ? 'BEGIN' : `SAVEPOINT ${SAVEPOINT}`);
    depth += 1;
    try {
      const result = run();
      // The work has to be finished when the function returns, or it would
      // be committed half done. The server's driver refuses this too.
      if (typeof (result as { then?: unknown } | null | undefined)?.then === 'function') {
        throw new TypeError('a transaction cannot return a promise');
      }
      database.run(outermost ? 'COMMIT' : `RELEASE ${SAVEPOINT}`);
      committed = outermost;
      return result;
    } catch (error) {
      try {
        database.run(outermost ? 'ROLLBACK' : `ROLLBACK TO ${SAVEPOINT}; RELEASE ${SAVEPOINT}`);
      } catch {
        // SQLite ends the transaction by itself after a few kinds of failure
        // (out of memory is the one that can happen here), and then there is
        // nothing left to roll back. The original error is the one to report.
      }
      throw error;
    } finally {
      depth -= 1;
      // Told last, with the transaction fully closed, so that a listener is
      // free to read the database or copy it.
      if (committed) {
        committed = false;
        if (open) {
          try {
            options.onCommit?.();
          } catch (error) {
            // The transaction is committed whatever the listener does. If its
            // failure escaped from here, the caller would be told that work
            // which has been done had failed.
            console.error('a listener for a committed transaction failed:', error);
          }
        }
      }
    }
  };

  // Migrating is part of opening. Its commit is not announced: the caller
  // does not have the store yet, and could do nothing with the news.
  migrate(raw, transaction);
  open = true;

  return {
    // The query builder's types are per driver and the server is written
    // against better-sqlite3's. The two differ in what `.run()` returns,
    // which nothing reads (see `Db` in the server's store).
    db: drizzle(database, { schema }) as unknown as Db,
    raw,
    transaction,
    changed: () => database.getRowsModified(),
    snapshot(): never {
      throw new Error('a database in memory has no file to back up to: take bytes() instead');
    },
    close: () => database.close(),
    bytes(): Uint8Array {
      if (depth !== 0) {
        throw new Error('the database cannot be copied in the middle of a transaction');
      }
      return database.export();
    },
    written(): number {
      const answer = database.exec('SELECT total_changes()');
      const count = answer[0]?.values[0]?.[0];
      if (typeof count !== 'number') throw new Error('SQLite did not say how much it has written');
      return count;
    },
  };
}

/** One statement, prepared afresh for each call and freed after it. */
function statement(database: Database, sql: string): RawStatement {
  const rows = (params: unknown[], limit: number): unknown[] => {
    const prepared = database.prepare(sql);
    try {
      prepared.bind(params as BindParams);
      const found: unknown[] = [];
      while (found.length < limit && prepared.step()) found.push(prepared.getAsObject());
      return found;
    } finally {
      prepared.free();
    }
  };

  return {
    all: (...params) => rows(params, Infinity),
    get: (...params) => rows(params, 1)[0],
    run: (...params) => {
      database.run(sql, params as BindParams);
      return undefined;
    },
  };
}
