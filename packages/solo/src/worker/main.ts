/**
 * The game server, in a Web Worker.
 *
 * The single-player build's page starts this file as a worker. It opens the
 * world on SQLite compiled to WebAssembly, starts the same rooms and routes
 * the server proper runs (`../host.ts`), and answers the page over
 * `postMessage` (`serve.ts`). The world is written to the browser's own
 * storage as it changes and read back the next time the page is opened.
 *
 * Why a worker and not the page itself: the server steps the simulation on a
 * timer and the client draws on the same clock. In one thread each would hold
 * the other up. In two they run as they do with a network between them.
 */

// First, and before anything of the server's: it supplies the globals the
// server's modules use while they load.
import './globals.ts';

import { SoloError, type FromWorker, type SoloOptions, type ToWorker } from '../protocol.ts';
import type { SqliteStore } from '../sqlite.ts';

import { eraseSaved, loadSaved, writeSaved } from './saved.ts';
import { serve, type Backing } from './serve.ts';

/**
 * How often the world is checked for something new to save.
 *
 * The same as the server's own interval for writing a flying hull's position
 * to its database, which is what bounds the loss if the page is closed
 * without warning: a few seconds of flight. Trades, builds and everything
 * else that moves money are written to the database as they happen.
 */
const SAVE_CHECK_MS = 2_000;

/** The name two tabs of this build compete for. Whoever holds it runs the world. */
const WORLD_LOCK = 'marque-solo-world';

const scope = self as unknown as DedicatedWorkerGlobalScope;

let store: SqliteStore | undefined;
/** The store's write count when it was last saved. Nothing saved yet is -1. */
let savedAt = -1;
/** Set once the kept world has been thrown away, so that it is not written back. */
let erased = false;
/** The save in progress, so that two never overlap. */
let saving: Promise<void> | undefined;

/**
 * Take the lock that says this tab runs the world, or learn that another has it.
 *
 * Two tabs would be two servers, each loading the same saved world and each
 * writing its own version back over the other's. The lock is held until the
 * worker goes away, which is when its tab is closed or reloaded.
 */
function holdTheWorld(): Promise<boolean> {
  // Only on a secure page (HTTPS or localhost). Elsewhere there is nothing to
  // ask, and the world runs unguarded.
  if (!('locks' in navigator)) return Promise.resolve(true);

  return new Promise<boolean>((resolve) => {
    void navigator.locks.request(WORLD_LOCK, { ifAvailable: true }, (lock) => {
      resolve(lock !== null);
      // Returning a promise that never settles is how a lock is kept.
      return lock === null ? undefined : new Promise<never>(() => undefined);
    });
  });
}

/** The server's settings for this world, under the names its configuration reads. */
function settingsFor(options: SoloOptions): Record<string, string> {
  return {
    // What a captain on the real server gets, bad-token refusals included.
    NODE_ENV: 'production',
    // In memory, which is also what tells the world not to write daily snapshots.
    DATABASE_URL: ':memory:',
    // Nobody to keep out.
    INVITE_CODE: '',
    // The admin page is a testing tool, and this is a testing build with one captain.
    ADMIN_CALLSIGNS: '*',
    ...(options.startingMarks !== undefined ? { STARTING_MARKS: String(options.startingMarks) } : {}),
    ...(options.timeScale !== undefined ? { ECONOMY_TIME_SCALE: String(options.timeScale) } : {}),
  };
}

async function save(): Promise<void> {
  // One at a time. A save asked for during another waits, then looks again:
  // there may be more to write than the first one took. If the first one
  // failed, that is its caller's to report, and this one tries for itself.
  while (saving) await saving.catch(() => undefined);
  if (!store || erased) return;

  const mark = store.written();
  if (mark === savedAt) return;

  saving = writeSaved(store.bytes())
    .then(() => {
      savedAt = mark;
      // Said to the page each time, so that it can be seen from outside that
      // the world as it stood a moment ago is the world that would come back.
      scope.postMessage({ kind: 'kept' } satisfies FromWorker);
    })
    .finally(() => {
      saving = undefined;
    });
  await saving;
}

const backing: Backing = {
  async boot(options) {
    if (!(await holdTheWorld())) {
      throw new SoloError('open-elsewhere', 'this world is already open in another tab');
    }

    // The server reads its settings once, as its modules load. So they are in
    // place before any of those modules is imported, and every import of the
    // server from here on is a dynamic one.
    globalThis.MARQUE_SETTINGS = settingsFor(options);

    const [{ default: initSqlJs }, { default: wasmUrl }, { openSqliteStore }] = await Promise.all([
      import('sql.js'),
      import('sql.js/dist/sql-wasm-browser.wasm?url'),
      import('../sqlite.ts'),
    ]);
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });

    const kept = await loadSaved();
    const restored = kept !== undefined;
    // Opening applies any migrations the kept world has not seen, and refuses
    // a world from a newer build than this one.
    store = openSqliteStore(new SQL.Database(kept));
    // A restored world is saved again only once something is written to it.
    // A new one is saved at the first check.
    savedAt = restored ? store.written() : -1;

    const { SYSTEM_CLOCK, World, setWorld } = await import('@marque/server/src/world/World.ts');
    setWorld(new World(SYSTEM_CLOCK, store));

    const { startHost } = await import('../host.ts');
    const host = await startHost();

    setInterval(() => {
      save().catch((error: unknown) => console.error('the world could not be saved:', error));
    }, SAVE_CHECK_MS);

    return { host, restored };
  },

  save,

  async erase() {
    erased = true;
    // Let a save that is already writing finish first, or it would put the
    // world back after this has removed it.
    while (saving) await saving.catch(() => undefined);
    await eraseSaved();
  },
};

const receive = serve(backing, (message, transfer = []) => scope.postMessage(message, transfer));

scope.onmessage = (event: MessageEvent<ToWorker>) => receive(event.data);
