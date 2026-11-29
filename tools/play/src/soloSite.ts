/**
 * The single-player site, built and served, with a browser to play it in.
 *
 * Two sessions play that site: on a desktop (`solo.ts`) and on a phone
 * (`phone.ts`). Both need it built, served as a static host serves it with
 * no game server anywhere, and a browser opened; and both need all three put
 * away again whatever happens. That is here once.
 */

import { resolve } from 'node:path';

import type * as Playwright from 'playwright';

import { findChromium, LAUNCH_ARGS } from '@marque/shots/browser';
import { start } from '@marque/shots/processes';

import { REPO_ROOT } from './harness.ts';
import { serveStatic, type StaticSite } from './staticSite.ts';

/** The sub-path the site is served under, as a repository's name is on GitHub Pages. */
export const MOUNT = 'marque';

/** Build the site, serve it on `port`, and play it. */
export async function withSoloSite(
  port: number,
  play: (browser: Playwright.Browser, site: StaticSite) => Promise<void>,
): Promise<void> {
  console.log('Building the single-player site...');
  const build = start('single-player build', 'pnpm', ['--filter', '@marque/solo', 'run', 'build'], {
    cwd: REPO_ROOT,
  });
  const code = await new Promise<number>((done) => build.child.on('exit', (exit) => done(exit ?? 1)));
  if (code !== 0) throw new Error(`the single-player build failed:\n${build.output()}`);

  const site = await serveStatic(resolve(REPO_ROOT, 'packages/solo/dist'), MOUNT, port);
  console.log(`Serving the built files at ${site.url}, and nothing else.`);

  try {
    const playwright = (await import('playwright')) as typeof Playwright;
    const executablePath = findChromium();
    const browser = await playwright.chromium.launch({
      args: [...LAUNCH_ARGS, '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
      ...(executablePath ? { executablePath } : {}),
    });
    try {
      await play(browser, site);
    } finally {
      await browser.close().catch(() => undefined);
    }
  } finally {
    await site.close();
  }
}
