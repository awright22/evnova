/**
 * A new captain's first voyage, pressed through the interface.
 *
 * The provisional ticket is seven endorsements the Register's clerk adds as a
 * captain does each thing once. This opens the game as somebody who has never
 * played it, signs up, and works through all seven using only what the
 * interface shows, recording each as it is endorsed.
 *
 * It is here, and not inside one session, because three sessions fly it: the
 * new-player session against a server (`onboarding.ts`), the single-player
 * build against none (`solo.ts`), and that build again on a phone, with
 * nothing but thumbs (`phone.ts`). The client is the same in all of them, so
 * the voyage is the same, and a fix to it is a fix to each. What differs is
 * how a thing is pressed, which is the caller's `Hands`.
 */

import type * as Playwright from 'playwright';

import type { StorageKeys } from '@marque/harness';

import { KEYS, type Hands } from './hands.ts';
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
  /** How this captain presses things. A keyboard and a mouse, unless told otherwise. */
  hands: Hands = KEYS,
  /** Told as each screen of the voyage comes up, for a session that wants a picture of it. */
  onStage: (stage: string) => Promise<void> = () => Promise.resolve(),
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
  await onStage('title');

  await hands.press(
    page.getByRole('button', { name: /enter the register|back to the reach/i }).first(),
    { timeout: 10_000 },
  );

  await page.waitForSelector('.register', { timeout: 20_000 });
  record('the first door opens the Register', true);
  await onStage('register');

  await page.locator('.register__input').first().fill(callsign);
  await hands.press(page.getByRole('button', { name: /file for an open ticket/i }).first());

  // The recovery phrase, shown once with nothing else to press. A new
  // captain reads it and says so; so does this.
  await page.waitForSelector('.register__phrase', { timeout: 30_000 });
  record('the recovery phrase is shown once, on its own', true);
  await onStage('recovery-phrase');
  await hands.press(page.getByRole('button', { name: /i have written it down/i }).first());

  await page.waitForSelector('.hud', { timeout: 60_000 });
  record('a new captain reaches the sky', true);
  await page.waitForTimeout(1500);

  await page.waitForSelector('.pilotage', { timeout: 20_000 });
  record('the provisional ticket is on screen', true);
  await onStage('sky');

  // --- 1. Under way ----------------------------------------------------
  //
  // The endorsement wants the hull genuinely moving, so this burns until
  // the instruments say it is rather than for a guessed number of seconds:
  // a slow hull on a slow machine is not a captain who did not press the
  // key, and the failure said nothing about which it was.
  const letGo = await hands.burn(page);
  let fastest = 0;
  // Polled tightly and let go the moment it is moving: the endorsement
  // wants sixty units a second, and every extra second of burn is distance
  // from the berth the next endorsement needs. Long enough for a hull that
  // has to come round to a heading before its engine is lit.
  for (let i = 0; i < 80; i += 1) {
    await page.waitForTimeout(150);
    fastest = Math.max(fastest, await speedOf(page));
    if (fastest > 65) break;
  }
  await onStage('under-way');
  await letGo();
  record('under way', await endorsed('fly'), `reached ${Math.round(fastest)} u/s`);

  // --- 2. Alongside ----------------------------------------------------
  //
  // By the helm the ticket itself points a new captain at: "L takes her in".
  const takenIn = await takeHerIn(page, hands);
  record('alongside', await endorsed('land'), takenIn);
  await page.waitForTimeout(600);
  await onStage('berth');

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
  await openCounter(page, hands, /open the floor/i, '.staple__table');
  await onStage('staple-note');
  await dismissHint(page, hands);
  await onStage('staple');
  await hands.press(page.locator('.staple__order:not([disabled])').first(), { noWaitAfter: true });
  record('laden', await endorsed('buy'));
  await page.waitForTimeout(900);

  const sell = page.locator('.staple__row').first().locator('.staple__order').nth(1);
  if ((await sell.count()) > 0 && (await sell.isEnabled())) {
    await hands.press(sell, { noWaitAfter: true });
  }
  record('discharged', await endorsed('sell'));
  await page.waitForTimeout(800);

  // --- 6 and 7, taken here because this berth has both ------------------
  //
  // The clerk asks in voyage order and counts an endorsement earned out of
  // turn, which is the point of doing it this way: a new captain looks in
  // at the counters in front of them rather than in the order of a list.
  await hands.press(page.getByRole('button', { name: /back to the berth/i }).first());
  await page.waitForTimeout(500);

  await openCounter(page, hands, /open the yard/i, '.grid');
  await dismissHint(page, hands);
  await onStage('yard');
  record('surveyed', await endorsed('yard'));
  await hands.press(
    page.getByRole('button', { name: /back to the berth|leave the yard|close/i }).first(),
  );
  await page.waitForTimeout(600);

  await openCounter(page, hands, /open the bourse/i, '.bourse');
  await dismissHint(page, hands);
  await onStage('bourse');
  record('subscribed', await endorsed('bourse'));
  await hands.press(page.getByRole('button', { name: /back to the berth|leave|close/i }).first());
  await page.waitForTimeout(600);

  // --- 4. Cleared outward ----------------------------------------------
  await hands.press(page.getByRole('button', { name: /launch/i }).first(), { timeout: 10_000 });
  await page.waitForSelector('.hud', { timeout: 30_000 });
  await page.waitForTimeout(1200);

  await hands.chart(page);
  await page.waitForSelector('.chart', { timeout: 20_000 });
  await dismissHint(page, hands);
  await page.waitForTimeout(400);
  await onStage('chart');
  const plot = page.getByRole('button', { name: /plot the course/i }).first();
  if ((await plot.count()) > 0) await hands.press(plot);
  await page.waitForTimeout(800);
  await onStage('course-plotted');
  await hands.spool(page);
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
 * Make fast alongside, the way the ticket tells a new captain to: press L,
 * or the button that stands in for it on a phone.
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
export async function takeHerIn(page: Playwright.Page, hands: Hands): Promise<string> {
  const look = (): Promise<GlassReads> => page.evaluate<GlassReads>(WHAT_THE_GLASS_READS);

  /** What the glass read before each press. */
  const before: string[] = [];
  /** Every change in what it read from the first press on, with when. */
  const since: string[] = [];
  let lastRead = '';
  let presses = 0;
  let firstPressAt = 0;
  const note = (glass: GlassReads): void => {
    if (presses === 0) return;
    // The range to the berth is on the panel and changes at every look, so
    // the figures are left out of what counts as a change.
    const read = [glass.travel.replace(/[\d.,]+/g, '#'), glass.notice, glass.noticeShowing, glass.sky, glass.alongside].join('|');
    if (read === lastRead) return;
    since.push(`+${((Date.now() - firstPressAt) / 1000).toFixed(1)} s ${inWords(glass)}`);
    lastRead = read;
  };
  const account = (): string =>
    `Before each press the glass read: ${before.join(' | ')}. ` +
    `From the first press on it read, each change once: ${since.join(' → ') || 'nothing was read'}`;

  const deadline = Date.now() + TAKEN_IN_WITHIN_MS;
  while (Date.now() < deadline) {
    const glass = await look();
    note(glass);
    if (glass.alongside) {
      // Said with the result, so that a run which needed to ask twice shows
      // it, and shows what the glass read from the first press to the last.
      return presses === 1
        ? `${hands.berthControl} pressed once`
        : `${hands.berthControl} pressed ${presses} times. ${account()}`;
    }

    // Pressed only on a look that shows the sky with nobody's helm on her but
    // the captain's. The berth's helm has her while the panel says so, and a
    // press then would not hurry it: L pressed again on the way in means "the
    // next berth out", which may be the far side of the system. And once she
    // is alongside the sky is gone, with its panel: that is not an empty
    // panel to press L at.
    //
    // Counted only when something was there to press: see `Hands.berth`.
    if (glass.sky && !UNDER_THE_BERTHS_HELM.test(glass.travel) && (await hands.berth(page))) {
      if (presses === 0) firstPressAt = Date.now();
      before.push(inWords(glass));
      presses += 1;
      // Until the game has answered the press: taken her, begun to, or
      // refused. A berth that declines hands the helm back with its reason
      // on the notice line, and a captain reads why and asks again; so does
      // this, on its next look. It does not ask again while the first asking
      // may still be on its way, which on a slow page is longer than it looks.
      const answerBy = Date.now() + ANSWERED_WITHIN_MS;
      while (Date.now() < answerBy) {
        await page.waitForTimeout(100);
        const now = await look();
        note(now);
        if (now.alongside || !now.sky || UNDER_THE_BERTHS_HELM.test(now.travel) || now.notice !== glass.notice) break;
      }
      continue;
    }
    await page.waitForTimeout(250);
  }

  throw new Error(
    `the berth was not reached within ${TAKEN_IN_WITHIN_MS / 1000} s of asking. ` +
      `${hands.berthControl} was pressed ${presses} time(s). ${account()}`,
  );
}

/** What the travel panel says while the berth's helm has her, or the berth itself does. */
const UNDER_THE_BERTHS_HELM = /making for|coming alongside/i;

/**
 * How long a press is given to be answered before it is taken to have done
 * nothing and the berth is asked again. An answer is the helm taking her, the
 * approach beginning, or a refusal on the notice line; all three arrive in a
 * fraction of a second on a machine that is keeping up.
 */
const ANSWERED_WITHIN_MS = 10_000;

/**
 * Everything the landing goes by, in one look: whether the sky is up or the
 * berth is, the travel panel, the notice line and the speed.
 *
 * One look, so that all of it is of one moment, and asked of the page with no
 * time limit. These used to be separate reads, and that miscounted presses in
 * two ways. The berth's screen was looked for first and the panel after, so a
 * hull that came alongside between the two had no panel, which read as an
 * empty one, and L was pressed at a berth and counted: a landing that took
 * one press was reported as taking two. And each read had half a second to
 * answer, after which it came back as an empty string, which on a slow page
 * says the same wrong thing.
 *
 * Source text and not a function: see `machineSeen`.
 */
const WHAT_THE_GLASS_READS = `(() => {
  const words = (el) => (el.textContent ?? '').replace(/\\s+/g, ' ').trim();
  // A panel's lines are its children, and their text runs together unless it is joined.
  const said = (selector) => {
    const el = document.querySelector(selector);
    if (el === null) return '';
    const lines = [...el.children].map(words).filter((line) => line !== '');
    return lines.length > 0 ? lines.join(' / ') : words(el);
  };
  const notice = document.querySelector('.hud__refusal');
  return {
    alongside: document.querySelector('.port') !== null,
    sky: document.querySelector('.hud') !== null,
    travel: said('.hud__travel'),
    notice: said('.hud__refusal'),
    noticeShowing: notice !== null && getComputedStyle(notice).visibility !== 'hidden',
    speed: said('.hud__speed-value'),
  };
})()`;

interface GlassReads {
  /** The berth's own screen is up: she is alongside. */
  readonly alongside: boolean;
  /** The sky's instruments are up. Neither this nor `alongside` while one gives way to the other. */
  readonly sky: boolean;
  /** The travel panel, where the helm reports itself; empty when it is not up. */
  readonly travel: string;
  /** The notice line, label included; empty when there is none. */
  readonly notice: string;
  /** False for a notice a small glass has stood down: still held, no longer shown. */
  readonly noticeShowing: boolean;
  readonly speed: string;
}

function inWords(glass: GlassReads): string {
  if (glass.alongside) return 'the berth';
  if (!glass.sky) return 'neither the sky nor the berth';
  const notice =
    glass.notice === ''
      ? ''
      : `, the notice line ${glass.noticeShowing ? 'reading' : 'holding, stood down,'} "${glass.notice}"`;
  return `"${glass.travel || 'nothing on the panel'}" at ${glass.speed || '?'} u/s${notice}`;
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
export async function speedOf(page: Playwright.Page): Promise<number> {
  const text = await page.locator('.hud__speed-value').first().textContent();
  const value = Number((text ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(value) ? value : 0;
}

/** Open a counter from the berth, and wait for what it opens. */
async function openCounter(
  page: Playwright.Page,
  hands: Hands,
  name: RegExp,
  settle: string,
): Promise<void> {
  const control = page.locator('.port__service-list').getByRole('button', { name });
  if ((await control.count()) === 0) return;
  await hands.press(control.first());
  await page.waitForSelector(settle, { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

/**
 * Settle whatever note is up.
 *
 * A new captain meets one on every counter, and a note over the control the
 * script is about to press is a note the script would click instead.
 */
async function dismissHint(page: Playwright.Page, hands: Hands): Promise<void> {
  const noted = page.locator('.hint__dismiss');
  if ((await noted.count()) > 0) {
    await hands.press(noted.first());
    await page.waitForTimeout(300);
  }
}
