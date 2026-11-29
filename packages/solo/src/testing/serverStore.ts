/**
 * The server's `db/index.ts`, on SQLite in WebAssembly, for its own tests.
 *
 * `pnpm test` runs the server's test files twice: once as they are, and once
 * with this module standing where their database driver is (the second vitest
 * project in `vitest.config.ts`). Every test that opens a store then gets the
 * single-player build's store instead, and has to pass on it. That is how the
 * two drivers are kept behaving alike as the game changes: by the tests that
 * already describe what the server does with its database.
 *
 * sql.js loads its WebAssembly asynchronously and the tests open their stores
 * synchronously, so the module is loaded here, once, before anything asks.
 */

import initSqlJs from 'sql.js';

import { schema, type Db, type RawDatabase, type RawStatement, type Store } from '@marque/server/src/db/store.ts';

import { openSqliteStore } from '../sqlite.ts';

const SQL = await initSqlJs();

/** A new, empty database in memory. The address is ignored: there is no file. */
export function openStore(_url: string): Store {
  return openSqliteStore(new SQL.Database());
}

export { schema };
export type { Db, RawDatabase, RawStatement, Store };
