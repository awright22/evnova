/**
 * Chromium discovery.
 *
 * Playwright normally manages its own browser download, but some environments
 * ship one already. Prefer an explicit path, then the environment's known
 * location, then whatever Playwright resolves for itself.
 */

import { existsSync } from 'node:fs';

/** Locations to try, in order, before falling back to Playwright's own. */
const CANDIDATES = [
  process.env.MARQUE_CHROMIUM,
  process.env.CHROME_PATH,
  '/opt/pw-browsers/chromium',
] as const;

export function findChromium(): string | undefined {
  for (const candidate of CANDIDATES) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Launch flags.
 *
 * `--no-sandbox` is required in containers. The GPU flags keep rendering
 * deterministic across machines so a capture diff reflects a real change rather
 * than a different driver.
 */
/**
 * A phone held sideways, as a browser context.
 *
 * The viewport is what a current iPhone gives a page in its browser with the
 * address bar showing, at that screen's own density. The touch screen is
 * what the client goes by: where a device's main pointer is a finger it
 * draws its helm on the glass, so nothing here has to ask it to.
 *
 * This is Chromium behaving as a phone. It is not Safari, and what only
 * Safari does differently is not found by anything that uses this.
 */
export const PHONE = {
  viewport: { width: 734, height: 343 },
  deviceScaleFactor: 3,
  hasTouch: true,
  isMobile: true,
} as const;

export const LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--force-color-profile=srgb',
  '--font-render-hinting=none',
  '--disable-lcd-text',
] as const;
