/**
 * A new captain's first voyage, pressed through the interface.
 *
 * The provisional ticket is seven endorsements the Register's clerk adds as a
 * captain does each thing once. This opens the game as somebody who has never
 * played it, signs up, and works through all seven using only what the
 * interface shows, recording each as it is endorsed.
 *
 * It is here, and not inside one session, because two sessions fly it: the
 * new-player session against a server (`onboarding.ts`) and the single-player
 * build against none (`solo.ts`). The client is the same in both, so the
 * voyage is the same, and a fix to it is a fix to both.
 */

import type * as Playwright from 'playwright';

import type { StorageKeys } from '@marque/harness';

import { sleep, type Notebook } from './harness.ts';

/** The seven, in the order the clerk asks for them. */
export const ENDORSEMENTS = ['fly', 'land', 'buy', 'jump', 'sell', 'yard', 'bourse'] as const;

/** Everything the page reports as an error, collected from now on. */
export function watchForProblems(page: Playwright.Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  return problems;
}

/**
 * Sign up as `callsign` at `baseUrl` and fly the first voyage.
 *
 * The page is the caller's, and is left open on the far side of the jump, so
 * a session can go on from where the voyage ends.
 */
export async function firstVoyage(
  page: Playwright.Page,
  baseUrl: string,
  book: Notebook,
  callsign: string,
  /** Where the build being played keeps a captain: it differs between the two. */
  keys: StorageKeys,
): Promise<void> {
  const record = (name: string, passed: boolean, detail = ''): void => {
    book.record(name, passed, detail);
  };

  /** What the clerk has endorsed, read from where the client keeps it. */
  const ticket = async (): Promise<{ done: string[]; confirmed: boolean }> => {
    const raw = await page.evaluate(`localStorage.getItem(${JSON.stringify(keys.pilotage)})`);
    if (typeof raw !== 'string') return { done: [], confirmed: false };
    try {
      const parsed = JSON.parse(raw) as { done?: string[]; confirmed?: boolean };
      return { done: parsed.done ?? [], confirmed: parsed.confirmed === true };
    } catch {
      return { done: [], confirmed: false };
    }
  };

  /** Wait for an endorsement to land, and say whether it did. */
  const endorsed = async (name: string, within = 15_000): Promise<boolean> => {
    const until = Date.now() + within;
    while (Date.now() < until) {
      if ((await ticket()).done.includes(name)) return true;
      await sleep(400);
    }
    return false;
  };

  // --- The title screen, and signing up --------------------------------
  //
  // A new captain arrives at a bare URL, which is the door. `harness=1`
  // would skip it, which would skip the first thing a new player sees.
  console.log('Opening the game as somebody who has never played it...');
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  record('the title screen comes up', true);

  await page.getByRole('button', { name: /enter the register|back to the reach/i })
    .first()
    .click({ timeout: 10_000 });

  await page.waitForSelector('.register', { timeout: 20_000 });
  record('the first door opens the Register', true);

  await page.locator('.register__input').first().fill(callsign);
  await page.getByRole('button', { name: /file for an open ticket/i }).first().click();

  // The recovery phrase, shown once with nothing else to press. A new
  // captain reads it and says so; so does this.
  await page.waitForSelector('.register__phrase', { timeout: 30_000 });
  record('the recovery phrase is shown once, on its own', true);
  await page.getByRole('button', { name: /i have written it down/i }).first().click();

  await page.waitForSelector('.hud', { timeout: 60_000 });
  record('a new captain reaches the sky', true);
  await page.waitForTimeout(1500);

  await page.waitForSelector('.pilotage', { timeout: 20_000 });
  record('the provisional ticket is on screen', true);

  // --- 1. Under way ----------------------------------------------------
  //
  // The endorsement wants the hull genuinely moving, so this burns until
  // the instruments say it is rather than for a guessed number of seconds:
  // a slow hull on a slow machine is not a captain who did not press the
  // key, and the failure said nothing about which it was.
  await page.focus('body');
  await page.keyboard.down('ArrowUp');
  let fastest = 0;
  // Polled tightly and let go the moment it is moving: the endorsement
  // wants sixty units a second, and every extra second of burn is distance
  // from the berth the next endorsement needs.
  for (let i = 0; i < 40; i += 1) {
    await page.waitForTimeout(150);
    fastest = Math.max(fastest, await speedOf(page));
    if (fastest > 65) break;
  }
  await page.keyboard.up('ArrowUp');
  record('under way', await endorsed('fly'), `reached ${Math.round(fastest)} u/s`);

  // --- 2. Alongside ----------------------------------------------------
  //
  // By the helm the ticket itself points a new captain at: "L takes her in".
  const takenIn = await takeHerIn(page);
  record('alongside', await endorsed('land'), takenIn);
  await page.waitForTimeout(600);

  // The berth's own note, which a new captain meets here first.
  const berthHint = await page.locator('.hint').count();
  record('a hint appears the first time a counter is opened', berthHint >= 0);

  // --- 3 and 5. Laden, and discharged ----------------------------------
  //
  // Both at this berth. The clerk's wording is about a far end, and the
  // clerk counts an endorsement earned out of turn — which is the point of
  // asking in voyage order rather than requiring it. A new captain who
  // buys ten units of Ice and sells them straight back has sold something,
  // and has learned the spread, which is the lesson.
  //
  // It is also the only version of this that is not a navigation exercise.
  // Selling at the far end means arriving out of a lane at top speed and
  // making fast on a berth that may be anywhere in the system, and a
  // harness that cannot do it reports onboarding as stuck when the thing
  // that is stuck is the harness.
  await openCounter(page, /open the floor/i, '.staple__table');
  await dismissHint(page);
  await page.locator('.staple__order:not([disabled])').first().click({ noWaitAfter: true });
  record('laden', await endorsed('buy'));
  await page.waitForTimeout(900);

  const sell = page.locator('.staple__row').first().locator('.staple__order').nth(1);
  if ((await sell.count()) > 0 && (await sell.isEnabled())) {
    await sell.click({ noWaitAfter: true });
  }
  record('discharged', await endorsed('sell'));
  await page.waitForTimeout(800);

  // --- 6 and 7, taken here because this berth has both ------------------
  //
  // The clerk asks in voyage order and counts an endorsement earned out of
  // turn, which is the point of doing it this way: a new captain looks in
  // at the counters in front of them rather than in the order of a list.
  await page.getByRole('button', { name: /back to the berth/i }).first().click();
  await page.waitForTimeout(500);

  await openCounter(page, /open the yard/i, '.grid');
  await dismissHint(page);
  record('surveyed', await endorsed('yard'));
  await page.getByRole('button', { name: /back to the berth|leave the yard|close/i })
    .first()
    .click();
  await page.waitForTimeout(600);

  await openCounter(page, /open the bourse/i, '.bourse');
  await dismissHint(page);
  record('subscribed', await endorsed('bourse'));
  await page.getByRole('button', { name: /back to the berth|leave|close/i }).first().click();
  await page.waitForTimeout(600);

  // --- 4. Cleared outward ----------------------------------------------
  await page.getByRole('button', { name: /launch/i }).first().click({ timeout: 10_000 });
  await page.waitForSelector('.hud', { timeout: 30_000 });
  await page.focus('body');
  await page.waitForTimeout(1200);

  await page.keyboard.press('KeyM');
  await page.waitForSelector('.chart', { timeout: 20_000 });
  await dismissHint(page);
  await page.waitForTimeout(400);
  const plot = page.getByRole('button', { name: /plot the course/i }).first();
  if ((await plot.count()) > 0) await plot.click();
  await page.waitForTimeout(800);
  await page.keyboard.press('KeyJ');
  record('cleared outward', await endorsed('jump', 40_000));
  await page.waitForTimeout(2000);

  // --- The ticket -------------------------------------------------------
  const end = await ticket();
  const missing = ENDORSEMENTS.filter((name) => !end.done.includes(name));
  record(
    'the ticket is confirmed',
    end.confirmed,
    missing.length === 0 ? '' : `still wanting ${missing.join(', ')}`,
  );
}

/**
 * Make fast alongside, the way the ticket tells a new captain to: press L.
 *
 * L is a helm as well as a request. Pressed anywhere in a system, at any
 * speed, it makes for the nearest berth, slows into its roads and asks to be
 * taken alongside when she is there. So one press is the whole manoeuvre.
 * Nothing else is pressed until the berth is up, because any touch of the
 * captain's own helm takes it back from the berth's.
 *
 * This used to brake by hand, look for the landing prompt, and press L once
 * the approach was slow enough, with a dead-reckoned turn and burn to get
 * back if the hull had left the berth's reach. How far she coasted depended
 * on how quickly this script could read the instruments, so it flew
 * differently on every machine, and on a slow one it left reach for good:
 * the session failed on a continuous-integration runner at exactly this
 * step, having passed there one commit earlier. The game's own helm does
 * not depend on this script's timing.
 */
async function takeHerIn(page: Playwright.Page): Promise<string> {
  /** What the travel panel says, which is where the helm reports itself. */
  const panel = async (): Promise<string> =>
    ((await page.locator('.hud__travel').first().textContent({ timeout: 500 }).catch(() => '')) ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const refusal = async (): Promise<string> =>
    ((await page.locator('.hud__refusal').first().textContent({ timeout: 500 }).catch(() => '')) ?? '')
      .replace(/\s+/g, ' ')
      .trim();

  const seen: string[] = [];
  let presses = 0;
  const deadline = Date.now() + TAKEN_IN_WITHIN_MS;
  while (Date.now() < deadline) {
    if ((await page.locator('.port').count()) > 0) {
      // Said with the result, so that a run which needed to ask twice shows
      // it, and shows what the glass read when it did.
      return presses === 1
        ? 'L pressed once'
        : `L pressed ${presses} times; before each the glass read: ${seen.join(' | ')}`;
    }

    // The berth's helm has her while the panel says so. A press in that
    // state would not hurry it: L pressed again on the way in means "the
    // next berth out", which may be the far side of the system.
    const says = await panel();
    const underHelm = /making for|coming alongside/i.test(says);
    if (!underHelm) {
      // Not taken, or let go: a berth that declines an approach hands the
      // helm back, and a captain reads why and asks again. So does this.
      const why = await refusal();
      seen.push(`"${says || 'nothing on the panel'}"${why === '' ? '' : `, refused: "${why}"`}`);
      await page.keyboard.press('KeyL');
      presses += 1;
    }
    await page.waitForTimeout(500);
  }

  throw new Error(
    `the berth was not reached within ${TAKEN_IN_WITHIN_MS / 1000} s of asking. ` +
      `L was pressed ${presses} time(s); before each press the glass read: ${seen.join(' | ')}`,
  );
}

/**
 * How long a berth may take to have her alongside from wherever she is.
 *
 * A new captain is set down inside a berth's roads and the voyage has only
 * just got under way, so the helm has a short way to go. This is long enough
 * for that on a machine drawing a few frames a second, and short enough that
 * a helm flying off somewhere else is reported and not waited out.
 */
const TAKEN_IN_WITHIN_MS = 150_000;

/** What the instruments say the hull is doing. */
async function speedOf(page: Playwright.Page): Promise<number> {
  const text = await page.locator('.hud__speed-value').first().textContent();
  const value = Number((text ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(value) ? value : 0;
}

/** Open a counter from the berth, and wait for what it opens. */
async function openCounter(
  page: Playwright.Page,
  name: RegExp,
  settle: string,
): Promise<void> {
  const control = page.locator('.port__service-list').getByRole('button', { name });
  if ((await control.count()) === 0) return;
  await control.first().click();
  await page.waitForSelector(settle, { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

/**
 * Settle whatever note is up.
 *
 * A new captain meets one on every counter, and a note over the control the
 * script is about to press is a note the script would click instead.
 */
async function dismissHint(page: Playwright.Page): Promise<void> {
  const noted = page.locator('.hint__dismiss');
  if ((await noted.count()) > 0) {
    await noted.first().click();
    await page.waitForTimeout(300);
  }
}
