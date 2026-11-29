/**
 * `node:fs/promises`, for the server running in a browser. See `fs.ts`.
 *
 * The Colyseus router imports it to serve static files, which nothing here
 * asks it to do.
 */

const unavailable = (what: string) => (): Promise<never> =>
  Promise.reject(
    new Error(`${what}: the single-player build runs in a browser and has no file system`),
  );

export const stat = unavailable('stat');
export const readFile = unavailable('readFile');

export default { stat, readFile };
