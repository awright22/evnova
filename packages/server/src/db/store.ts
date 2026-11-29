/**
 * The database as the rest of the server sees it.
 *
 * An interface with no driver in it. The server runs on SQLite through
 * better-sqlite3 (`index.ts`); the single-player build runs the same server in
 * a browser, where the database is SQLite compiled to WebAssembly
 * (`packages/solo`). Everything outside this directory is written against
 * this file, so neither build knows which one it has.
 *
 * Economic actions are single transactions. `transaction()` is the only way
 * they are written, so "it fully applies or it doesn't happen" is a property
 * of the code and not a convention.
 */

import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

import { CURRENT_SCHEMA_VERSION, MIGRATIONS } from './schema.ts';
import * as schema from './schema.ts';

/**
 * The query builder's type.
 *
 * Named after one driver because the builder's types are per driver. The two
 * drivers differ at run time in one way that matters: what `.run()` returns.
 * Nothing reads that result. Ask `Store.changed()` instead.
 */
export type Db = BetterSQLite3Database<typeof schema>;

/** A prepared statement, as far as anything here uses one. */
export interface RawStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): unknown;
}

/** The connection underneath the query builder, for the few plain-SQL reads. */
export interface RawDatabase {
  prepare(sql: string): RawStatement;
  exec(sql: string): unknown;
}

export interface Store {
  readonly db: Db;
  readonly raw: RawDatabase;
  /** Run a function inside one transaction. It fully applies or it does not. */
  transaction<T>(run: () => T): T;
  /** How many rows the last statement inserted, updated or deleted. */
  changed(): number;
  /** Back the database up to a file. Only a store that lives in a file can. */
  snapshot(toPath: string): void;
  close(): void;
}

/**
 * Apply any migrations the database has not seen.
 *
 * The version lives in the database and not in a filename, so a database that
 * has been copied between machines still knows what it is. `inTransaction`
 * is the store's own, because how a transaction is opened is the driver's
 * business.
 */
export function migrate(raw: RawDatabase, inTransaction: (run: () => void) => void): void {
  raw.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

  const row = raw.prepare(`SELECT value FROM meta WHERE key = 'schema_version'`).get() as
    | { value: string }
    | undefined;
  const current = row ? Number(row.value) : 0;

  if (current > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `database is at schema version ${current}, but this build understands ${CURRENT_SCHEMA_VERSION}. ` +
        'Run a newer build, or restore an older snapshot.',
    );
  }

  const pending = MIGRATIONS.filter((m) => m.version > current);
  if (pending.length === 0) return;

  inTransaction(() => {
    for (const migration of pending) {
      raw.exec(migration.up);
      raw
        .prepare(
          `INSERT INTO meta (key, value) VALUES ('schema_version', ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        )
        .run(String(migration.version));
    }
  });

  console.log(
    `database migrated from schema ${current} to ${pending[pending.length - 1]!.version}`,
  );
}

export { schema };
