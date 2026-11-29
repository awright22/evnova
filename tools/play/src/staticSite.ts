/**
 * A folder of built files, served as a static host serves them.
 *
 * The single-player build is published as plain files, with nothing behind
 * them. This serves a build the same way so that a session can prove it needs
 * nothing else: no game server, no rewrite rules, no special headers.
 *
 * It serves the folder under a sub-path and nothing above it, because that is
 * how a project site on GitHub Pages is laid out (`/<repository>/`), and a
 * build that only works at a domain's root would pass a check that served it
 * there and then fail when published.
 */

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

import { requirePortFree } from '@marque/harness';

/** What each kind of file is served as. A kind that is missing here is a fault, and is reported as one. */
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export interface Served {
  readonly path: string;
  readonly status: number;
}

export interface StaticSite {
  /** Where the site is, with its trailing slash. */
  readonly url: string;
  /** The origin it is served from, for telling its requests from any others. */
  readonly origin: string;
  /** Every request answered, in order. */
  readonly served: readonly Served[];
  /** Anything the server itself could not do, which is a fault in the check and not in the game. */
  readonly faults: readonly string[];
  close(): Promise<void>;
}

/** Serve `directory` at `http://127.0.0.1:<port>/<mount>/`. */
export async function serveStatic(directory: string, mount: string, port: number): Promise<StaticSite> {
  await requirePortFree(port, 'a static site');

  const base = `/${mount}/`;
  const served: Served[] = [];
  const faults: string[] = [];

  const server: Server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://site').pathname);

    const answer = (status: number, headers: Record<string, string> = {}, body = ''): void => {
      served.push({ path, status });
      response.writeHead(status, headers);
      response.end(body);
    };

    if (path === `/${mount}`) {
      answer(301, { location: base });
      return;
    }
    if (!path.startsWith(base)) {
      answer(404, { 'content-type': 'text/plain' }, 'nothing is served outside the site');
      return;
    }

    const relative = path.slice(base.length) || 'index.html';
    const file = normalize(join(directory, relative));
    if (file !== directory && !file.startsWith(directory + sep)) {
      answer(404, { 'content-type': 'text/plain' }, 'nothing is served outside the site');
      return;
    }

    const type = TYPES[extname(file)];
    stat(file).then(
      (found) => {
        if (!found.isFile()) {
          answer(404, { 'content-type': 'text/plain' }, 'not found');
          return;
        }
        if (type === undefined) {
          // Served with a guessed type, a script or a WebAssembly module would
          // be refused by the browser and the session would report a broken
          // game. It is the check that is short of an entry.
          faults.push(`no content type is listed for ${relative}; add its extension to staticSite.ts`);
          answer(500, { 'content-type': 'text/plain' }, 'unlisted file type');
          return;
        }
        served.push({ path, status: 200 });
        response.writeHead(200, { 'content-type': type, 'content-length': String(found.size) });
        createReadStream(file).pipe(response);
      },
      () => answer(404, { 'content-type': 'text/plain' }, 'not found'),
    );
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  const origin = `http://127.0.0.1:${port}`;
  return {
    url: `${origin}${base}`,
    origin,
    served,
    faults,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
