/**
 * The database connection, for the server as it runs on a machine.
 *
 * SQLite through Drizzle and better-sqlite3, opened once per process.
 * Write-ahead logging is on so a reader never blocks the simulation, and
 * foreign keys are enforced so a pilot row cannot outlive its account.
 *
 * What the rest of the server sees is `store.ts`.
 */

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

import { migrate, schema, type Db, type RawDatabase, type RawStatement, type Store } from './store.ts';

export function openStore(url: string): Store {
  const file = url === ':memory:' ? url : url.replace(/^file:/, '');

  if (file !== ':memory:') {
    mkdirSync(dirname(file), { recursive: true });
  }

  const raw = new Database(file);

  // Write-ahead logging: a reader never blocks a writer, which matters when a
  // snapshot runs while the world is ticking.
  raw.pragma('journal_mode = WAL');
  // Durability without an fsync per write. A crash can lose the last
  // transaction, which is what the few-seconds position flush already allows.
  raw.pragma('synchronous = NORMAL');
  raw.pragma('foreign_keys = ON');
  // Fail fast rather than hanging the tick if something else holds the lock.
  raw.pragma('busy_timeout = 4000');

  migrate(raw, (run) => raw.transaction(run)());

  const changes = raw.prepare<[], { n: number }>('SELECT changes() AS n');

  return {
    db: drizzle(raw, { schema }),
    raw,
    transaction<T>(run: () => T): T {
      return raw.transaction(run)();
    },
    changed(): number {
      return changes.get()?.n ?? 0;
    },
    snapshot(toPath: string): void {
      mkdirSync(dirname(toPath), { recursive: true });
      // better-sqlite3's backup is online: it does not stop the world.
      raw.exec(`VACUUM INTO '${toPath.replace(/'/g, "''")}'`);
    },
    close(): void {
      raw.close();
    },
  };
}

export { schema };
export type { Db, RawDatabase, RawStatement, Store };
