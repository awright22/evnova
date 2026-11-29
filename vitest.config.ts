import { resolve } from 'node:path';

import { defineConfig } from 'vitest/config';

const here = import.meta.dirname;

/**
 * Two runs of the tests.
 *
 * `unit` is every test file as written.
 *
 * `server-on-wasm` is the server's test files again, with the database driver
 * swapped: wherever one of them imports `db/index.ts` (SQLite through native
 * code) it gets the single-player build's store instead (the same SQLite as
 * WebAssembly, `packages/solo`). The single-player build runs the server on
 * that store, so everything the server's tests say about its database has to
 * hold there too. The native driver is replaced with a module that throws, so
 * a test in this run cannot reach it by another road and pass for the wrong
 * reason.
 */
export default defineConfig({
  test: {
    reporters: ['default'],
    projects: [
      {
        test: {
          name: 'unit',
          include: ['packages/**/*.test.ts?(x)', 'tools/**/*.test.ts?(x)'],
          exclude: ['**/node_modules/**', '**/dist/**'],
          environment: 'node',
        },
      },
      {
        resolve: {
          alias: [
            {
              find: /^\.\.?\/db\/index\.ts$/,
              replacement: resolve(here, 'packages/solo/src/testing/serverStore.ts'),
            },
            {
              find: /^better-sqlite3$/,
              replacement: resolve(here, 'packages/solo/src/testing/noNativeDriver.ts'),
            },
          ],
        },
        test: {
          name: 'server-on-wasm',
          include: ['packages/server/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/dist/**'],
          environment: 'node',
        },
      },
    ],
  },
});
