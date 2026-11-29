/**
 * Stands where `better-sqlite3` is in the `server-on-wasm` test run.
 *
 * That run exists to prove the server's tests pass on SQLite in WebAssembly.
 * If any of them could still load the native driver, it could pass on the
 * wrong one, so loading it is an error there.
 */

throw new Error(
  'the native SQLite driver was loaded in the server-on-wasm test run: ' +
    'a test reached db/index.ts by a path vitest.config.ts does not replace',
);
