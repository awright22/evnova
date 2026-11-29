/**
 * The icons a phone puts on its home screen, drawn from one picture.
 *
 * A phone wants the game's icon as a bitmap at its own sizes, and will not
 * take the vector the browser tab uses. So `packages/client/public/icon.svg`
 * is the picture, and this draws it at each size a phone asks for. The
 * bitmaps are committed: this is run again only when the picture changes.
 *
 *   pnpm icons
 */

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type * as Playwright from 'playwright';

import { findChromium, LAUNCH_ARGS } from './browser.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = resolve(HERE, '../../../packages/client/public');

/** Each file a phone asks for, and how many pixels across it is. */
const SIZES = [
  // What an iPhone puts on its home screen.
  { file: 'apple-touch-icon.png', px: 180 },
  // What the manifest names, for Android.
  { file: 'icon-192.png', px: 192 },
  { file: 'icon-512.png', px: 512 },
] as const;

async function main(): Promise<void> {
  const picture = await readFile(resolve(PUBLIC, 'icon.svg'), 'utf8');

  const playwright = (await import('playwright')) as typeof Playwright;
  const executablePath = findChromium();
  const browser = await playwright.chromium.launch({
    args: [...LAUNCH_ARGS],
    ...(executablePath ? { executablePath } : {}),
  });

  try {
    for (const { file, px } of SIZES) {
      const page = await browser.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
      // The picture as the whole of a page exactly its own size.
      await page.setContent(
        `<style>html,body{margin:0;background:#000}svg{display:block;width:${px}px;height:${px}px}</style>${picture}`,
      );
      const bitmap = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: px, height: px } });
      await writeFile(resolve(PUBLIC, file), bitmap);
      await page.close();
      console.log(`  ${file}: ${px} by ${px}, ${bitmap.byteLength} bytes`);
    }
  } finally {
    await browser.close();
  }
}

await main();
