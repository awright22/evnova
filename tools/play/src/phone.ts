/**
 * The single-player build, played on a phone with nothing but thumbs.
 *
 * A phone has no keyboard, so the client draws its helm on the glass: a
 * stick, and buttons for everything a key does. This plays the built site on
 * a page that looks like a phone held sideways to the browser (a touch
 * screen, a phone's viewport) and never presses a key. Through the interface
 * a player uses:
 *
 *   1. the client has to take the device for a phone without being told;
 *   2. a new captain flies the same first voyage as `pnpm play:new`, by the
 *      stick and by taps, and no key is pressed from start to finish;
 *   3. two thumbs have to work at once: the brake held while the stick is;
 *   4. held upright, the view has to say so and stand the helm down, and
 *      take it up again when the phone is turned back;
 *   5. alongside, the berth has to scroll under a finger and keep the three
 *      buttons that leave it on the glass;
 *   6. the setting that turns the helm off has to turn it off, and back on.
 *
 * This is Chromium behaving as a phone. It is not Safari, and it is not a
 * hand: it finds a control that cannot be pressed or a screen that cannot be
 * left, and it cannot say how the stick feels. `docs/HUMAN_TODO.md` has what
 * is left for a real phone.
 *
 *   pnpm play:phone
 *   pnpm play:phone -- --slow 6      the same, with the page six times slower
 *   pnpm play:phone -- --shots       and keep a picture of each screen it passes
 */

import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import type * as Playwright from 'playwright';

import { storageKeys } from '@marque/harness';
import { PHONE } from '@marque/shots/browser';

import { firstVoyage, speedOf, takeHerIn, watchForProblems } from './firstVoyage.ts';
import {
  type Hands,
  helmButton,
  LEFT_THUMB,
  middleOf,
  pushStick,
  RIGHT_THUMB,
  thumbs,
  Touches,
} from './hands.ts';
import { Notebook, REPO_ROOT, slowPages, slowdownAsked } from './harness.ts';
import { withSoloSite } from './soloSite.ts';
import type { StaticSite } from './staticSite.ts';

const SITE_PORT = 4177;
const CALLSIGN = 'All Thumbs';

/** Where the single-player build keeps its captain. */
const KEYS = storageKeys('kept');

/** Where the pictures go, when they are asked for. */
const SHOTS = resolve(REPO_ROOT, 'artifacts/phone');

// Read in the page, and written as text because this tool is typed for Node
// and has no `document` of its own.
/** Count every key that goes down, where a reload cannot lose the count. */
const COUNT_KEYS = `window.addEventListener('keydown', () => {
  const before = Number(sessionStorage.getItem('check.keys-pressed') ?? '0');
  sessionStorage.setItem('check.keys-pressed', String(before + 1));
}, { capture: true });`;
/** How many keys have gone down on the page since it was opened. */
const KEYS_PRESSED = `Number(sessionStorage.getItem('check.keys-pressed') ?? '0')`;
/** What the client has decided about the device, as it says on the root. */
const WHAT_THE_ROOT_SAYS = `({ touch: document.documentElement.dataset.touch ?? '', glass: document.documentElement.dataset.glass ?? '', coarse: matchMedia('(pointer: coarse)').matches })`;
interface RootSays {
  readonly touch: string;
  readonly glass: string;
  readonly coarse: boolean;
}
/** How much berth there is, how much of it shows, and how far down it has been scrolled. */
const HOW_TALL_THE_BERTH_IS = `(() => { const el = document.querySelector('.port__terminal'); return el === null ? null : { content: el.scrollHeight, shown: el.clientHeight, scrolled: el.scrollTop }; })()`;
interface BerthHeight {
  readonly content: number;
  readonly shown: number;
  readonly scrolled: number;
}
/** What the helm itself shows: where the stick is, and whether the brake is held. */
/**
 * Take the flight view's graphics context away and give it back, as a phone
 * does to a page that has been in the background. Says why not when it
 * cannot, and nothing when it has. The canvas is marked first, so that a
 * view built again afterwards can be told from the one this was done to.
 */
const TAKE_THE_GRAPHICS_AWAY = `(async () => {
  const canvas = document.querySelector('.flight__canvas canvas');
  if (!canvas) return 'there is no flight canvas on the page';
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  if (!gl) return 'the flight canvas gave no graphics context back';
  const lose = gl.getExtension('WEBGL_lose_context');
  if (!lose) return 'this browser cannot take a graphics context away on request';
  canvas.setAttribute('data-taken', 'true');
  const lost = new Promise((done) => canvas.addEventListener('webglcontextlost', () => done(null), { once: true }));
  const back = new Promise((done) => canvas.addEventListener('webglcontextrestored', () => done('back'), { once: true }));
  lose.loseContext();
  await lost;
  // Not from inside the event that says it is lost: a browser refuses to
  // give a context back until that event has been heard out, and says so
  // only in its console. A task later it will.
  await new Promise((done) => setTimeout(done, 0));
  lose.restoreContext();
  const gaveUp = new Promise((done) => setTimeout(() => done('not back'), 15000));
  if ((await Promise.race([back, gaveUp])) !== 'back') {
    return 'the browser did not give the graphics context back within fifteen seconds of being asked';
  }
  return '';
})()`;
/** Whether the sky on the page is a new one, open, and not the one whose graphics were taken. */
const THE_SKY_IS_BUILT_AGAIN = `(() => {
  const canvas = document.querySelector('.flight__canvas canvas');
  return canvas !== null && !canvas.hasAttribute('data-taken') && document.querySelector('.flight__entry--open') !== null;
})()`;

const WHAT_THE_HELM_SHOWS = `({ stick: document.querySelector('.touch__stick')?.getAttribute('data-zone') ?? 'not drawn', brake: document.querySelector('.touch__button[data-action="brake"]')?.hasAttribute('data-held') ?? false })`;
interface HelmShows {
  readonly stick: string;
  readonly brake: boolean;
}
/** What each button of the on-screen helm asks for. */
const BUTTONS_ON_THE_HELM = `[...document.querySelectorAll('.touch__button')].map((button) => button.getAttribute('data-action') ?? '?')`;
/** Whether an element is drawn at all: on the page, and not hidden by its stylesheet. */
const drawn = (selector: string): string =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el !== null && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0; })()`;

/** The hull is under way at this many units a second, and stopped under the other. */
const UNDER_WAY = 60;
const STOPPED = 5;

const book = new Notebook();

function record(name: string, passed: boolean, detail = ''): void {
  book.record(name, passed, detail);
}

async function main(): Promise<void> {
  await withSoloSite(SITE_PORT, play);
  await book.report('phone');
}

async function play(browser: Playwright.Browser, site: StaticSite): Promise<void> {
  const context = await browser.newContext({ ...PHONE });
  const slowdown = slowdownAsked();
  if (slowdown > 1) console.log(`Running the page ${slowdown} times slower than this machine would.`);
  slowPages(context, slowdown);

  // Every key that goes down anywhere on the page, counted where a reload
  // cannot lose it. Typing a callsign into the Register is not one of them:
  // a field is filled the way a phone's own keyboard fills it, as text.
  await context.addInitScript(COUNT_KEYS);

  const page = await context.newPage();
  const problems = watchForProblems(page);
  const touches = await Touches.on(page);

  const wantShots = process.argv.includes('--shots');
  if (wantShots) {
    await rm(SHOTS, { recursive: true, force: true });
    await mkdir(SHOTS, { recursive: true });
  }
  let taken = 0;
  const picture = async (stage: string): Promise<void> => {
    if (!wantShots) return;
    taken += 1;
    await page.screenshot({ path: resolve(SHOTS, `${String(taken).padStart(2, '0')}-${stage}.png`) });
  };

  try {
    await session(page, site, touches, problems, picture);
  } catch (error) {
    // What the page was showing when it stopped, said before anything else:
    // a control that was never found says nothing about why it was not there.
    const text = ((await page.locator('body').innerText().catch(() => '')) || 'nothing').replace(/\s+/g, ' ');
    const stuck = resolve(REPO_ROOT, 'artifacts/phone-stuck.png');
    await page.screenshot({ path: stuck }).catch(() => undefined);
    console.error(`\nThe session stopped. On the glass: ${text.slice(0, 500)}`);
    console.error(`The page reported ${problems.length} error(s)${problems.length === 0 ? '.' : `: ${problems.slice(0, 5).join(' | ')}`}`);
    console.error(`A picture of it is at ${stuck}`);
    throw error;
  } finally {
    await context.close();
  }
}

/** The session itself: the voyage, and what is checked on the far side of it. */
async function session(
  page: Playwright.Page,
  site: StaticSite,
  touches: Touches,
  problems: readonly string[],
  picture: (stage: string) => Promise<void>,
): Promise<void> {
  const hands = thumbs(touches);

  // --- 1 and 2. The first voyage, by thumbs --------------------------------
  console.log('Flying the first voyage on a phone...');
  let decided = false;
  await firstVoyage(page, site.url, book, CALLSIGN, KEYS, hands, async (stage) => {
    if (!decided) {
      // Asked once, on the first screen: what the client made of the device.
      decided = true;
      const root = await page.evaluate<RootSays>(WHAT_THE_ROOT_SAYS);
      if (!root.coarse) {
        // Not a finding about the game. The client decides by this, so a
        // browser that does not report it cannot be used to check the client.
        throw new Error(
          'this browser does not report a finger as its main pointer under touch emulation, ' +
            'so it cannot stand in for a phone here',
        );
      }
      record(
        'the client takes the device for a phone without being told',
        root.touch === 'on' && root.glass === 'small',
        `the root says touch ${root.touch || 'nothing'}, glass ${root.glass || 'nothing'}`,
      );
    }
    if (stage === 'sky') {
      record(
        'the helm is drawn on the glass',
        (await page.evaluate(drawn('.touch__zone'))) === true &&
          (await helmButton(page, 'land').count()) > 0 &&
          (await helmButton(page, 'chart').count()) > 0 &&
          (await helmButton(page, 'brake').count()) > 0,
        await whatIsOnTheHelm(page),
      );
    }
    await picture(stage);
  });

  const pressed = Number(await page.evaluate(KEYS_PRESSED));
  record('and not one key was pressed from the title to the far side of the lane', pressed === 0, `${pressed} key(s) went down`);

  // --- 3. Two thumbs at once -------------------------------------------------
  //
  // The voyage ends in flight on the far side. The stick is pushed to its
  // rim and held there; with it still held, the other thumb holds the brake,
  // which outranks the stick, and then lets go, which gives the stick back.
  // If the second touch cancelled the first she would not get under way
  // again, and if it never registered she would never stop.
  await page.waitForSelector('.hud', { timeout: 60_000 });
  await page.waitForSelector('.touch__zone', { timeout: 30_000 });
  await picture('far-side');
  await pushStick(page, touches, 0);
  const made = await until(() => speedOf(page), (speed) => speed > UNDER_WAY, 60_000);
  const helmFirst = await page.evaluate<HelmShows>(WHAT_THE_HELM_SHOWS);

  const brake = await middleOf(helmButton(page, 'brake'), 'the Brake button');
  await touches.put(RIGHT_THUMB, brake.x, brake.y);
  await picture('two-thumbs');
  const stopped = await until(() => speedOf(page), (speed) => speed < STOPPED, 60_000);
  const helmBoth = await page.evaluate<HelmShows>(WHAT_THE_HELM_SHOWS);

  await touches.lift(RIGHT_THUMB);
  const again = await until(() => speedOf(page), (speed) => speed > UNDER_WAY, 60_000);
  const helmAfter = await page.evaluate<HelmShows>(WHAT_THE_HELM_SHOWS);
  await touches.liftAll();
  const shows = (helm: HelmShows): string => `stick ${helm.stick}, brake ${helm.brake ? 'held' : 'up'}`;
  record(
    'the brake can be held while the stick is, and let go while it still is',
    made.ok && stopped.ok && again.ok,
    `${Math.round(made.last)} u/s by the stick (${shows(helmFirst)}); ` +
      `${Math.round(stopped.last)} with the brake held as well (${shows(helmBoth)}); ` +
      `${Math.round(again.last)} with it let go (${shows(helmAfter)})`,
  );

  // --- 3b. A thumb at rest in the corner ---------------------------------------
  //
  // Where a thumb rests is the corner of the glass. Put down there and not
  // moved, it has pushed the stick nowhere, and the stick has to say so: it
  // once took its centre from fifty pixels in, and read this as a hard push.
  const zone = await page.locator('.touch__zone').first().boundingBox();
  if (!zone) throw new Error('the stick is not on the glass: the on-screen helm was never drawn');
  await until(() => page.evaluate<HelmShows>(WHAT_THE_HELM_SHOWS), (helm) => helm.stick === 'rest', 10_000);
  await touches.put(LEFT_THUMB, zone.x + 4, zone.y + zone.height - 4);
  const resting = await until(
    () => page.evaluate<HelmShows>(WHAT_THE_HELM_SHOWS),
    (helm) => helm.stick !== 'rest',
    10_000,
  );
  await picture('thumb-in-the-corner');
  await touches.lift(LEFT_THUMB);
  record(
    'a thumb that lands in the corner of the glass and stays there asks for nothing',
    resting.ok && resting.last.stick === 'held',
    `four pixels in from the corner, the stick shows "${resting.last.stick}"`,
  );

  // --- 3c. A button pressed once, with the stick held ---------------------------
  //
  // A browser makes a click out of a lone finger only, so a button that
  // waited for a click did nothing while the other thumb was steering. The
  // chart is the one such button that is always there to be pressed.
  await pushStick(page, touches, 0);
  const chartButton = await middleOf(helmButton(page, 'chart'), 'the Chart button');
  await touches.put(RIGHT_THUMB, chartButton.x, chartButton.y);
  await touches.lift(RIGHT_THUMB);
  const opened = await until(async () => (await page.locator('.chart').count()) > 0, (is) => is, 10_000);
  await picture('chart-with-the-stick-held');
  await touches.liftAll();
  record(
    'Chart opens under one thumb while the other holds the stick',
    opened.ok,
    opened.ok ? '' : 'the chart did not open',
  );
  if (opened.ok) {
    await hands.press(page.locator('.chart').getByRole('button', { name: /^close$/i }).first());
    await page.waitForSelector('.chart', { state: 'detached', timeout: 20_000 });
  }
  await page.waitForSelector('.touch__zone', { timeout: 30_000 });

  // --- 3d. The page put away with a thumb still down ---------------------------
  //
  // A phone locked in the middle of a burn. The page is told it is being
  // put away (a `pagehide`, which is one of the three things it listens
  // for; nothing here can really lock a phone), and the stick has to be let
  // go although the thumb never lifted.
  await pushStick(page, touches, 0);
  const pushed = await until(
    () => page.evaluate<HelmShows>(WHAT_THE_HELM_SHOWS),
    (helm) => helm.stick === 'burn',
    10_000,
  );
  await page.evaluate(`window.dispatchEvent(new Event('pagehide'))`);
  const putAway = await until(
    () => page.evaluate<HelmShows>(WHAT_THE_HELM_SHOWS),
    (helm) => helm.stick === 'rest',
    10_000,
  );
  await touches.liftAll();
  record(
    'when the page is put away the stick is let go, though the thumb never lifted',
    pushed.ok && putAway.ok,
    `the stick showed "${pushed.last.stick}" under the thumb and "${putAway.last.stick}" once the page was told`,
  );

  // --- 3e. The graphics taken away and given back -------------------------------
  //
  // What a phone does to a page left in the background. The worlds and the
  // cloud behind them are drawn once and kept, and came back blank; the view
  // is built again from nothing when its graphics are given back.
  const cannot = await page.evaluate<string>(TAKE_THE_GRAPHICS_AWAY);
  if (cannot !== '') throw new Error(`the sky's graphics could not be taken away to see what follows: ${cannot}`);
  const builtAgain = await until(() => page.evaluate<boolean>(THE_SKY_IS_BUILT_AGAIN), (is) => is, 60_000);
  await page.waitForSelector('.touch__zone', { timeout: 30_000 });
  await picture('graphics-given-back');
  record(
    'the sky is built again when the browser takes its graphics away and gives them back',
    builtAgain.ok,
    builtAgain.ok ? '' : 'the same canvas was still on the page a minute later',
  );

  // --- 4. Held upright ---------------------------------------------------------
  const sideways = page.viewportSize();
  if (!sideways) throw new Error('the page has no viewport to turn');
  await page.setViewportSize({ width: sideways.height, height: sideways.width });
  const told = await until(
    async () => ({
      notice: (await page.evaluate(drawn('.flight__turn'))) === true,
      helm: (await page.evaluate(drawn('.touch'))) === true,
    }),
    (now) => now.notice && !now.helm,
    10_000,
  );
  await picture('held-upright');
  record(
    'held upright, the view says to turn it and the helm stands down',
    told.ok,
    `the notice is ${told.last.notice ? 'up' : 'not up'}, the helm is ${told.last.helm ? 'still drawn' : 'not drawn'}`,
  );

  await page.setViewportSize(sideways);
  const back = await until(
    async () => ({
      notice: (await page.evaluate(drawn('.flight__turn'))) === true,
      helm: (await page.evaluate(drawn('.touch__zone'))) === true,
    }),
    (now) => !now.notice && now.helm,
    10_000,
  );
  record(
    'and turned back, the helm is on the glass again',
    back.ok,
    `the notice is ${back.last.notice ? 'still up' : 'down'}, the helm is ${back.last.helm ? 'drawn' : 'not drawn'}`,
  );

  // --- 5. Alongside ------------------------------------------------------------
  //
  // Asked for the way it is asked for in practice: one thumb still pushing
  // the stick, the other pressing Berth. A stick that has not moved since is
  // not a hand taking the helm back, so the berth's pilot keeps her; if it
  // were, Berth would be pressed here over and over and she would never arrive.
  await pushStick(page, touches, Math.PI);
  const otherThumb: Hands = {
    ...hands,
    async berth(onPage) {
      const box = await helmButton(onPage, 'land').first().boundingBox().catch(() => null);
      if (!box) return false;
      await touches.put(RIGHT_THUMB, box.x + box.width / 2, box.y + box.height / 2);
      await touches.lift(RIGHT_THUMB);
      return true;
    },
  };
  const takenIn = await takeHerIn(page, otherThumb);
  await page.waitForSelector('.port__terminal', { timeout: 30_000 });
  await touches.liftAll();
  record('the far berth is reached by the Berth button, pressed with a thumb still on the stick', true, takenIn);
  await picture('far-berth');

  // The three buttons that leave the berth, where a thumb can reach them
  // without scrolling for them.
  const glass = page.viewportSize() ?? sideways;
  const leaving: string[] = [];
  for (const name of [/chart/i, /settings/i, /launch/i]) {
    const box = await page.locator('.port__actions').getByRole('button', { name }).first().boundingBox();
    const onGlass =
      box !== null && box.x >= 0 && box.y >= 0 && box.x + box.width <= glass.width && box.y + box.height <= glass.height;
    if (!onGlass) leaving.push(`${String(name)} is ${box === null ? 'not drawn' : `at ${Math.round(box.x)},${Math.round(box.y)}`}`);
  }
  record('Chart, Settings and Launch are on the glass at a berth', leaving.length === 0, leaving.join('; '));

  // And everything else is reached by scrolling, with a finger.
  const terminal = page.locator('.port__terminal').first();
  const tall = await page.evaluate<BerthHeight | null>(HOW_TALL_THE_BERTH_IS);
  if (tall === null) throw new Error("the berth's terminal is not on the page, so nothing can be said about it");
  if (tall.content <= tall.shown) {
    record('the berth fits the glass without scrolling', true, `${tall.content} px of berth on ${tall.shown} px of glass`);
  } else {
    const at = await middleOf(terminal, "the berth's terminal");
    await touches.put(LEFT_THUMB, at.x, at.y + at.height * 0.3);
    await touches.slide(LEFT_THUMB, at.x, at.y - at.height * 0.3, 10);
    // Dragged and left, not flicked: Settings is pressed next, and a tap that
    // lands while a flicked berth is still coasting stops it and presses nothing.
    await touches.liftAtRest(LEFT_THUMB);
    const moved = await until(
      async () => (await page.evaluate<BerthHeight | null>(HOW_TALL_THE_BERTH_IS))?.scrolled ?? 0,
      (top) => top > tall.scrolled,
      5_000,
    );
    record(
      'the berth scrolls under a finger',
      moved.ok,
      `${tall.content} px of berth on ${tall.shown} px of glass; scrolled from ${tall.scrolled} to ${Math.round(moved.last)}`,
    );
    await picture('far-berth-scrolled');
  }

  // --- 6. The setting --------------------------------------------------------------
  await hands.press(page.locator('.port__actions').getByRole('button', { name: /settings/i }).first());
  const setting = page.getByRole('group', { name: /on-screen helm/i });
  await setting.waitFor({ timeout: 10_000 });
  await picture('settings');
  await hands.press(setting.getByRole('button', { name: /^off$/i }));
  await hands.press(page.getByRole('button', { name: /^back$/i }).first());
  await page.waitForSelector('.port__terminal', { timeout: 20_000 });
  await hands.press(page.locator('.port__actions').getByRole('button', { name: /launch/i }).first());
  await page.waitForSelector('.hud', { timeout: 30_000 });
  await page.waitForSelector('.hud__speed-value', { timeout: 30_000 });
  const off = (await page.evaluate(drawn('.touch'))) === true;
  record('turned off in Settings, the helm is not drawn', !off, off ? 'it is still drawn' : '');
  await picture('helm-off');

  // And the way back for a captain who turned it off on a phone by mistake.
  // In the sky with no helm and no keys there is nothing to press, and
  // Settings is reached from a berth or from the title. So: reload, which
  // comes up at the title, and put it back from there.
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  await page.waitForSelector('.title__solo[data-world="up"]', { timeout: 60_000 });
  await hands.press(page.getByRole('button', { name: /^settings$/i }).first());
  const putBack = page.getByRole('group', { name: /on-screen helm/i });
  await putBack.waitFor({ timeout: 10_000 });
  await hands.press(putBack.getByRole('button', { name: /as the device asks/i }));
  await hands.press(page.getByRole('button', { name: /^back$/i }).first());
  await page.waitForSelector('.title__plate', { timeout: 20_000 });
  await hands.press(page.locator('.title__doors .button--primary').first());
  // Where she comes back to is whatever the world had written down when the
  // page was reloaded: the sky she was in, or the berth she had left a
  // moment before, if the launch had not been kept yet. Both are the game
  // working, and which it is depends on how fast this machine got here. From
  // a berth she is launched again, with a tap.
  const cameBack = await until(
    async () =>
      (await page.locator('.hud').count()) > 0
        ? 'the sky'
        : (await page.locator('.port__terminal').count()) > 0
          ? 'a berth'
          : '',
    (where) => where !== '',
    60_000,
  );
  if (!cameBack.ok) throw new Error('after the reload neither a sky nor a berth came up within a minute');
  if (cameBack.last === 'a berth') {
    await hands.press(page.locator('.port__actions').getByRole('button', { name: /launch/i }).first());
    await page.waitForSelector('.hud', { timeout: 60_000 });
  }
  const on = await until(async () => (await page.evaluate(drawn('.touch__zone'))) === true, (is) => is, 30_000);
  record(
    'and it can be put back from the title, without a key',
    on.ok,
    `she came back to ${cameBack.last}${cameBack.last === 'a berth' ? ' and was launched by a tap' : ''}`,
  );

  // --- Throughout -----------------------------------------------------------------
  record('nothing was reported as an error', problems.length === 0, problems.slice(0, 3).join(' | '));

}

/** Which controls the on-screen helm is showing, by what each asks for. */
async function whatIsOnTheHelm(page: Playwright.Page): Promise<string> {
  const actions = await page.evaluate<string[]>(BUTTONS_ON_THE_HELM);
  return actions.length === 0 ? 'no buttons at all' : `the stick, and ${actions.join(', ')}`;
}

/**
 * Wait for something on the page to become so, and say what it last was.
 *
 * On the page's own state and not on a timer. The limit is only how long a
 * thing that is never going to happen is waited for.
 */
async function until<T>(
  read: () => Promise<T>,
  enough: (value: T) => boolean,
  withinMs: number,
): Promise<{ ok: boolean; last: T }> {
  const deadline = Date.now() + withinMs;
  let last = await read();
  while (!enough(last) && Date.now() < deadline) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    last = await read();
  }
  return { ok: enough(last), last };
}

await main();
