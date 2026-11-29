/**
 * Where the single-player world is kept between visits: IndexedDB.
 *
 * One record: the database, as the bytes of a SQLite file. IndexedDB is the
 * browser's store for data of this size and it is available in a worker.
 * `localStorage` is neither: it holds text, a few megabytes of it, and a
 * worker cannot reach it.
 *
 * The browser may clear this when the device runs short of space, unless the
 * page has been granted persistent storage, which the page asks for.
 */

const DATABASE = 'marque-solo';
const RECORDS = 'world';
const KEY = 'database';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(RECORDS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('the browser would not open its storage'));
    request.onblocked = () => reject(new Error('the browser is holding its storage for another tab'));
  });
}

/** Run one request in its own transaction, and settle when the transaction has. */
async function inTransaction<T>(
  mode: IDBTransactionMode,
  ask: (records: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(RECORDS, mode);
      const request = ask(transaction.objectStore(RECORDS));
      // Not on the request's own success: a write has only been kept once the
      // transaction around it completes.
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('the browser abandoned the write'));
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('the browser could not finish the write'));
    });
  } finally {
    database.close();
  }
}

/** The saved world, or nothing if there is none. */
export async function loadSaved(): Promise<Uint8Array | undefined> {
  const found = await inTransaction<unknown>('readonly', (records) => records.get(KEY));
  if (found === undefined) return undefined;
  if (!(found instanceof Uint8Array)) {
    throw new Error('what this browser has saved for the world is not a database');
  }
  return found;
}

export async function writeSaved(bytes: Uint8Array): Promise<void> {
  await inTransaction('readwrite', (records) => records.put(bytes, KEY));
}

export async function eraseSaved(): Promise<void> {
  await inTransaction('readwrite', (records) => records.delete(KEY));
}
