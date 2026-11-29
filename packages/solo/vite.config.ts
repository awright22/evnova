import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

import { SOLO_HOST } from './src/protocol.ts';

/**
 * The single-player build.
 *
 * The client, unchanged, with the game server bundled beside it to run in a
 * Web Worker. The output is static files that need no server of their own,
 * so they can be put on GitHub Pages or opened from any static host.
 *
 * It builds the client's own page (`packages/client/index.html`) and swaps
 * one thing in it: the entry script, for `src/entry.ts`, which starts the
 * worker and then loads the client.
 *
 * The server was written for Node. The few Node modules it and the Colyseus
 * core import are pointed at stand-ins that work in a browser (`src/node/`).
 * They are named one by one, and anything Node-only that is not on the list
 * fails the build, so a new one cannot slip into the bundle as an empty stub
 * and fail later, in play.
 */

const here = import.meta.dirname;
const client = resolve(here, '../client');
const require = createRequire(import.meta.url);

const standIn = (file: string): string => resolve(here, 'src/node', file);

/** The client's own entry script, as its page names it. */
const CLIENT_ENTRY = '<script type="module" src="/src/main.tsx"></script>';

/** Load this build's entry point where the client's page loads the client's. */
function soloEntry(): Plugin {
  return {
    name: 'marque-solo-entry',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!html.includes(CLIENT_ENTRY)) {
          throw new Error(
            `the client's page no longer contains ${CLIENT_ENTRY}; ` +
              'the single-player build replaces that tag and cannot find it',
          );
        }
        return html.replace(
          CLIENT_ENTRY,
          '<script type="module" src="../solo/src/entry.ts"></script>',
        );
      },
    },
  };
}

/**
 * Modules that must never be in a browser bundle. Importing one is a mistake
 * to fix, not to stub: the native database driver, the server's network
 * transport and its launcher, and any Node module without a stand-in above.
 *
 * `ws` is not on the list. The Colyseus client imports it for use outside a
 * browser, and the package itself resolves to a browser stub.
 */
const NODE_ONLY = /^(better-sqlite3|@colyseus\/ws-transport|@colyseus\/tools|colyseus|node:.*)$/;

function refuseNodeOnly(): Plugin {
  return {
    name: 'marque-solo-refuse-node-only',
    enforce: 'pre',
    resolveId(source, importer) {
      if (NODE_ONLY.test(source)) {
        throw new Error(
          `${source} cannot run in a browser, and ${importer ?? 'something'} imports it. ` +
            'Either keep that import out of what the single-player build loads, ' +
            'or give it a stand-in in packages/solo/src/node and name it in vite.config.ts.',
        );
      }
      return null;
    },
  };
}

export default defineConfig(({ mode }) => ({
  root: client,
  // Relative, so the same files work at a domain's root, under a repository's
  // name on GitHub Pages, or in any folder they are copied to.
  base: './',
  define: {
    // An address that cannot exist. Requests to it are answered on the page.
    __SERVER_URL__: JSON.stringify(`ws://${SOLO_HOST}`),
    __BUILD_VERSION__: JSON.stringify(process.env.MARQUE_VERSION ?? `dev-${mode}`),
  },
  resolve: {
    alias: [
      { find: /^(node:)?crypto$/, replacement: standIn('crypto.ts') },
      { find: /^(node:)?fs$/, replacement: standIn('fs.ts') },
      { find: /^(node:)?fs\/promises$/, replacement: standIn('fs-promises.ts') },
      { find: /^(node:)?path$/, replacement: standIn('path.ts') },
      { find: /^(node:)?os$/, replacement: standIn('os.ts') },
      { find: /^(node:)?url$/, replacement: standIn('url.ts') },
      { find: /^(node:)?https?$/, replacement: standIn('nothing.ts') },
      // Packages published to do in a browser what the Node module of the
      // same name does. The trailing slash asks for the package, not Node's own.
      { find: /^(node:)?events$/, replacement: require.resolve('events/') },
      { find: /^(node:)?buffer$/, replacement: require.resolve('buffer/') },
      // Optional packages the Colyseus core tries to load and does without.
      {
        find: /^(@pm2\/io|@colyseus\/redis-presence|@colyseus\/redis-driver)$/,
        replacement: standIn('absent.ts'),
      },
    ],
  },
  plugins: [refuseNodeOnly(), react(), soloEntry()],
  worker: {
    format: 'es',
    plugins: () => [refuseNodeOnly()],
  },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    target: 'es2023',
    sourcemap: true,
    // The worker carries the whole server and its content. The page keeps to
    // the client's own budget; this limit is for the worker's one large file.
    chunkSizeWarningLimit: 2500,
  },
}));
