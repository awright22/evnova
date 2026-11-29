/**
 * The scripted new-player session.
 *
 * M9's first done-when: "A scripted new-player session completes onboarding
 * without getting stuck." Onboarding here is the provisional ticket — seven
 * endorsements the Register's clerk adds as a captain does each thing once —
 * so this opens the game as somebody who has never played it, works through
 * all seven using only what the interface shows, and checks the ticket is
 * confirmed at the end.
 *
 *   pnpm play:new
 *   pnpm play:new -- --slow 6      the same, with the page six times slower
 *
 * It is a browser rather than the verify harnesses' bot client, because
 * those have no screens and onboarding is screens.
 */

import type * as Playwright from 'playwright';

import { storageKeys } from '@marque/harness';

import { firstVoyage, watchForProblems } from './firstVoyage.ts';
import { Notebook, openSession, slowPages, slowdownAsked } from './harness.ts';

const SERVER_PORT = 2579;
const PREVIEW_PORT = 4175;
const CALLSIGN = 'First Voyage';

const book = new Notebook();

async function main(): Promise<void> {
  // Nothing seeded: a new player is new, and signs up through the Register
  // like anybody else.
  const session = await openSession({
    name: 'onboarding',
    serverPort: SERVER_PORT,
    previewPort: PREVIEW_PORT,
  });

  try {
    await play(session.browser, session.baseUrl);
  } finally {
    await session.close();
  }

  await book.report('onboarding');
}

/** Play the first session, pressing only what a new captain would see. */
async function play(browser: Playwright.Browser, baseUrl: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  slowPages(context, slowdownAsked());
  const page = await context.newPage();
  const problems = watchForProblems(page);

  await firstVoyage(page, baseUrl, book, CALLSIGN, storageKeys('server'));

  if (problems.length > 0) {
    console.warn(`  page errors:\n    ${problems.slice(0, 5).join('\n    ')}`);
  }
  await context.close();
}

await main();
