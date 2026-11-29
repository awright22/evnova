/**
 * `node:fs`, for the server running in a browser: there is no file system.
 *
 * The server touches files in three places, and none of them runs in the
 * single-player build: the daily snapshot (skipped for a database in memory),
 * the tick trace (off unless a path is set) and the Colyseus development cache
 * (off outside its dev mode). They still import these names, so the names
 * exist. Asking whether a file exists is answered truthfully. Anything else
 * throws and says why, so a path that should never run cannot fail quietly.
 */

function unavailable(what: string): never {
  throw new Error(`${what}: the single-player build runs in a browser and has no file system`);
}

export const existsSync = (_path: string): boolean => false;
export const appendFileSync = (): never => unavailable('appendFileSync');
export const mkdirSync = (): never => unavailable('mkdirSync');
export const readFileSync = (): never => unavailable('readFileSync');
export const readdirSync = (): never => unavailable('readdirSync');
export const renameSync = (): never => unavailable('renameSync');
export const rmSync = (): never => unavailable('rmSync');
export const writeFileSync = (): never => unavailable('writeFileSync');

export default {
  existsSync,
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
};
