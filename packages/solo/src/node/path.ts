/**
 * `node:path`, for the server running in a browser.
 *
 * POSIX rules, with `/` standing for the working directory. Only the calls the
 * server and the Colyseus core make are here. Nothing in the single-player
 * build opens a file, so these only ever build a name that is never used; they
 * are still correct, because a name that is quietly wrong is worse than none.
 */

export const sep = '/';

/** Collapse `.`, `..` and repeated separators. */
function tidy(path: string): string {
  const absolute = path.startsWith('/');
  const kept: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (kept.length > 0 && kept[kept.length - 1] !== '..') kept.pop();
      else if (!absolute) kept.push('..');
      continue;
    }
    kept.push(part);
  }
  const joined = kept.join('/');
  if (absolute) return `/${joined}`;
  return joined === '' ? '.' : joined;
}

export function join(...parts: string[]): string {
  const joined = parts.filter((part) => part !== '').join('/');
  const tidied = tidy(joined);
  // A separator on the end is kept, as Node keeps it. `resolve` drops it.
  return joined.endsWith('/') && !tidied.endsWith('/') ? `${tidied}/` : tidied;
}

/** An absolute path, reading the parts from the right until one is absolute. */
export function resolve(...parts: string[]): string {
  let path = '';
  for (let i = parts.length - 1; i >= 0 && !path.startsWith('/'); i--) {
    const part = parts[i]!;
    if (part !== '') path = path === '' ? part : `${part}/${path}`;
  }
  return tidy(path.startsWith('/') ? path : `/${path}`);
}

export function dirname(path: string): string {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const cut = trimmed.lastIndexOf('/');
  if (cut === -1) return '.';
  return cut === 0 ? '/' : trimmed.slice(0, cut);
}

export function basename(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1);
}

export default { sep, join, resolve, dirname, basename };
