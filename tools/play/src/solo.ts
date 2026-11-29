/**
 * The single-player build, played from its published files with no server.
 *
 * The single-player build runs the game server inside the page, in a Web
 * Worker, on a database kept in the browser (`packages/solo`). Its tests cover
 * everything about that which can run in Node. This covers the rest: the
 * built bundle, a real worker, SQLite as WebAssembly, the browser's storage.
 *
 * It builds the site, serves the files as a static host would, and starts no
 * game server at all. Then, through the interface a player uses:
 *
 *   1. a new captain flies the same first voyage as `pnpm play:new`;
 *   2. the page is reloaded, and the world and the captain have to come back;
 *      and a throwaway world (`?keep=off`) has to leave both as they were;
 *   3. a second tab has to be refused, because two would save over each other;
 *   4. the admin page has to open and its ledger has to reconcile;
 *   5. a captain the world does not know has to be sent to the Register;
 *   6. Settings has to start a new world, with nothing of the old one left;
 *   7. the options in the address (`?marks=`, `?speed=`) have to take effect.
 *
 * Throughout, every request the page makes is recorded. At the end none may
 * have left the static site, and no WebSocket may have been opened. And a
 * sign-in on a real server, planted in the browser's storage before the game
 * is first opened, has to be exactly as it was.
 *
 *   pnpm play:solo
 *   pnpm play:solo -- --slow 6     the same, with every page six times slower
 */

import type * as Playwright from 'playwright';

import { storageKeys } from '@marque/harness';
import { describeMachine, machineSeen } from '@marque/harness/machine';
import { TICK_RATE } from '@marque/shared';
import { SOLO_HOST } from '@marque/solo/protocol';

import { firstVoyage, watchForProblems } from './firstVoyage.ts';
import { Notebook, slowPages, slowdownAsked } from './harness.ts';
import { withSoloSite } from './soloSite.ts';
import type { StaticSite } from './staticSite.ts';

const SITE_PORT = 4176;
const CALLSIGN = 'Sailing Alone';
/** The captain entered in the throwaway world. */
const PASSING = 'Passing Through';
/** A purse no opening kit comes to, so that seeing it proves the option reached the world. */
const ASKED_MARKS = 250_000;
const ASKED_SPEED = 20;

// Read in the page, and written as text because this tool is typed for Node
// and has no `document` of its own.
/** How many times the page says the world has been written to storage. */
const TIMES_KEPT = `Number(document.documentElement.dataset.worldKept ?? '0')`;
const SYSTEM_IS_NAMED = `(document.querySelector('.hud__system-name')?.textContent ?? '').trim() !== ''`;
/** The purse on the glass, as a number. Zero until the server's first word on it arrives. */
const PURSE_ON_GLASS = `Number((document.querySelector('.hud__purse-value')?.textContent ?? '').replace(/[^0-9-]/g, '') || 'NaN')`;

/** The server's reason for refusing a device token it has no account for. */
const REFUSED_TOKEN = 'bad-token';

/** Where the single-player build keeps its captain, which is not where the other build does. */
const KEYS = storageKeys('kept');
/** And where the build played against a server keeps its own, on the same address. */
const SERVER_KEYS = storageKeys('server');
/** A sign-in on a real server, which nothing this build does may touch. */
const SERVER_CAPTAIN = {
  token: 'a-token-from-the-real-server',
  callsign: 'Elsewhere',
  ticket: JSON.stringify({ done: ['fly', 'land'], confirmed: false }),
} as const;

const book = new Notebook();

function record(name: string, passed: boolean, detail = ''): void {
  book.record(name, passed, detail);
}

async function main(): Promise<void> {
  await withSoloSite(SITE_PORT, play);
  await book.report('solo');
}

async function play(browser: Playwright.Browser, site: StaticSite): Promise<void> {
  // One context for the whole session: the world is kept in the browser's
  // storage, and a second context would be a second browser with none.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const slowdown = slowdownAsked();
  if (slowdown > 1) console.log(`Running every page ${slowdown} times slower than this machine would.`);
  slowPages(context, slowdown);

  /** Every address anything in this context asked for, and every socket opened. */
  const asked: string[] = [];
  const sockets: string[] = [];
  context.on('request', (request) => asked.push(request.url()));
  context.on('page', (opened) => opened.on('websocket', (socket) => sockets.push(socket.url())));

  const page = await context.newPage();
  const problems = watchForProblems(page);

  // --- Before anything: a captain from somewhere else --------------------------
  //
  // Published beside the game played against a server, this build shares
  // the browser's storage with it. So the session starts with what that
  // game leaves on a device, and checks at the end that it is all still
  // there. Written by a script that runs ahead of the page's own, the first
  // time any page here loads and never again: a second writing would put back
  // anything the game had wrongly removed, and hide it.
  await context.addInitScript(
    ([keys, captain, once]) => {
      if (localStorage.getItem(once) !== null) return;
      localStorage.setItem(once, 'yes');
      localStorage.setItem(keys.deviceToken, captain.token);
      localStorage.setItem(keys.callsign, captain.callsign);
      localStorage.setItem(keys.pilotage, captain.ticket);
    },
    [SERVER_KEYS, SERVER_CAPTAIN, 'check.planted-a-server-captain'] as const,
  );

  // --- 1. The first voyage ------------------------------------------------
  console.log('Flying the first voyage with no server...');
  await firstVoyage(page, site.url, book, CALLSIGN, KEYS);

  // What the server in the worker says about itself, while there is a hull
  // in the sky for it to step.
  await reportStepRate(page);

  // --- 2. A reload ----------------------------------------------------------
  //
  // The voyage ends on the far side of a lane with a hold that has been
  // bought and sold out of, so the system and the purse are both something
  // other than a new captain's, and both have to survive.
  await page.waitForSelector('.hud', { timeout: 60_000 });
  const before = { system: await systemOnGlass(page), purse: await purseOnGlass(page) };
  await untilKept(page);

  console.log('Reloading the page...');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  const restored = await worldSays(page, 'up');
  record('a reload finds the world that was kept', /kept here/.test(restored) && !/new world/.test(restored), restored);

  const door = (await page.locator('.title__doors .button--primary').textContent()) ?? '';
  record('the title knows the captain is coming back', /back to the reach/i.test(door), door);

  await page.locator('.title__doors .button--primary').click();
  await page.waitForSelector('.hud', { timeout: 60_000 });
  await page.waitForFunction(SYSTEM_IS_NAMED, undefined, { timeout: 30_000 });
  await untilPurseReads(page, before.purse);
  const after = { system: await systemOnGlass(page), purse: await purseOnGlass(page) };
  record(
    'the captain is where the voyage left them',
    after.system !== '' && after.system === before.system,
    `${before.system} before, ${after.system} after`,
  );
  record(
    'with the purse the voyage left them',
    Number.isFinite(after.purse) && after.purse === before.purse,
    `${before.purse} M before, ${after.purse} M after`,
  );

  // --- 2b. A throwaway world ----------------------------------------------------
  //
  // Asked for in the address. It has to be a new world with no captain, and
  // it has to leave the kept world and the kept captain exactly as they were,
  // even though a captain is entered in it on the same device.
  await page.goto(`${site.url}?keep=off`, { waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  const throwaway = await worldSays(page, 'up');
  record('?keep=off makes a throwaway world', /throwaway/.test(throwaway), throwaway);
  const throwawayDoor = (await page.locator('.title__doors .button--primary').textContent()) ?? '';
  record('with no captain in it', /enter the register/i.test(throwawayDoor), throwawayDoor);

  await page.locator('.title__doors .button--primary').click();
  await page.waitForSelector('.register', { timeout: 20_000 });
  await page.locator('.register__input').first().fill(PASSING);
  await page.getByRole('button', { name: /file for an open ticket/i }).first().click();
  await page.waitForSelector('.register__phrase', { timeout: 30_000 });
  await page.getByRole('button', { name: /i have written it down/i }).first().click();
  await page.waitForSelector('.hud', { timeout: 60_000 });
  await page.waitForFunction(SYSTEM_IS_NAMED, undefined, { timeout: 30_000 });
  const passing = ((await page.locator('.hud__callsign').first().textContent()) ?? '').trim();
  record('a captain can be entered in it and reach the sky', passing === PASSING, passing);

  await page.goto(site.url, { waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  const backToKept = await worldSays(page, 'up');
  record(
    'the kept world is there again afterwards',
    /kept here/.test(backToKept) && !/new world/.test(backToKept),
    backToKept,
  );
  await page.locator('.title__doors .button--primary').click();
  await page.waitForSelector('.hud', { timeout: 60_000 });
  await page.waitForFunction(SYSTEM_IS_NAMED, undefined, { timeout: 30_000 });
  await untilPurseReads(page, before.purse);
  const keptCaptain = {
    callsign: ((await page.locator('.hud__callsign').first().textContent()) ?? '').trim(),
    system: await systemOnGlass(page),
    purse: await purseOnGlass(page),
  };
  record(
    'and its captain is the one the device goes back to, untouched',
    keptCaptain.callsign === CALLSIGN &&
      keptCaptain.system === before.system &&
      keptCaptain.purse === before.purse,
    `${keptCaptain.callsign} in ${keptCaptain.system} with ${keptCaptain.purse} M`,
  );

  // --- 3. A second tab --------------------------------------------------------
  const second = await context.newPage();
  await second.goto(site.url, { waitUntil: 'load' });
  await second.waitForSelector('.title__plate', { timeout: 30_000 });
  const refusedLine = await worldSays(second, 'failed');
  record('a second tab does not start a second world', /another tab/.test(refusedLine), refusedLine);
  await second.locator('.title__doors .button--primary').click();
  await second.waitForSelector('.boot__failure', { timeout: 20_000 });
  const heading = (await second.locator('.boot__failure h2').textContent()) ?? '';
  record('and says why, where the game would have been', /another tab/i.test(heading), heading);
  await second.close();

  // --- 4. The admin page -------------------------------------------------------
  //
  // Reached by address, as on a server. It asks the server whether this
  // device may see it, and in this build every captain may.
  await page.goto(`${site.url}?admin`, { waitUntil: 'load' });
  await page.waitForSelector('.admin__ledger, .admin--refused', { timeout: 30_000 });
  const adminOpen = (await page.locator('.admin--refused').count()) === 0;
  record('the admin page opens for the one captain there is', adminOpen);
  if (adminOpen) {
    const reconciles = (await page.locator('.admin__ledger .admin__ok').count()) > 0;
    const verdict = (await page.locator('.admin__ledger .panel-header .micro').first().textContent()) ?? '';
    record('and the ledger reconciles after the voyage', reconciles, verdict.trim());
  }

  // --- 5. A captain the world does not know ------------------------------------
  //
  // The world is the kept one, so nothing clears the stored captain. The
  // token is swapped for one no world issued, which is what a device holds
  // after its account has been moved to another.
  await page.goto(site.url, { waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  await worldSays(page, 'up');
  await untilKept(page);
  const realToken = await page.evaluate((key) => {
    const held = localStorage.getItem(key);
    localStorage.setItem(key, 'a-token-no-world-issued');
    return held;
  }, KEYS.deviceToken);
  const problemsBefore = problems.length;
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  await worldSays(page, 'up');
  await page.locator('.title__doors .button--primary').click();
  const sentToRegister = await page
    .waitForSelector('.register__notice', { timeout: 30_000 })
    .then(() => true, () => false);
  record(
    'a captain the world does not know is sent to the Register, not left at a refusal',
    sentToRegister,
    sentToRegister ? ((await page.locator('.register__notice').textContent()) ?? '') : await whatIsUp(page),
  );
  await page.evaluate(
    ([key, token]: [string, string | null]) => {
      if (token !== null) localStorage.setItem(key, token);
    },
    [KEYS.deviceToken, realToken] as [string, string | null],
  );

  // The server logs a refused token as an error, and in this build the
  // server's log is the page's console. That one line is this step working.
  // It is taken out of the session's errors here, by what it says, so that
  // anything else reported during the step still counts against the session.
  const provoked = problems.splice(problemsBefore);
  const refusals = provoked.filter((line) => line.includes(REFUSED_TOKEN));
  problems.push(...provoked.filter((line) => !line.includes(REFUSED_TOKEN)));
  record(
    'and the server refused the token, which is what sent them there',
    refusals.length > 0,
    refusals.length > 0 ? `${refusals.length} refusal(s) logged` : 'the server logged no refusal',
  );

  // --- 6. Starting over ---------------------------------------------------------
  await page.goto(site.url, { waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  await worldSays(page, 'up');
  await page.getByRole('button', { name: /^settings$/i }).first().click();
  const block = page.locator('section[aria-label="This world"]');
  await block.waitFor({ timeout: 10_000 });
  await block.getByRole('button', { name: /start a new world/i }).click();
  await Promise.all([
    page.waitForEvent('load', { timeout: 30_000 }),
    block.getByRole('button', { name: /throw it away/i }).click(),
  ]);
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  const startedOver = await worldSays(page, 'up');
  record('Settings starts a new world', /new world/.test(startedOver), startedOver);

  const left = await page.evaluate(
    (keys) => ({
      callsign: localStorage.getItem(keys.callsign),
      token: localStorage.getItem(keys.deviceToken),
      ticket: localStorage.getItem(keys.pilotage),
    }),
    KEYS,
  );
  record(
    'and nothing of the old captain is left on the device',
    left.callsign === null && left.token === null && left.ticket === null,
    JSON.stringify(left),
  );
  const newDoor = (await page.locator('.title__doors .button--primary').textContent()) ?? '';
  record('so the title offers the Register again', /enter the register/i.test(newDoor), newDoor);

  // --- 7. The options in the address ---------------------------------------------
  //
  // The world just made has no captain yet, so the purse a new one is given
  // is the one asked for here.
  await page.goto(`${site.url}?marks=${ASKED_MARKS}&speed=${ASKED_SPEED}`, { waitUntil: 'load' });
  await page.waitForSelector('.title__plate', { timeout: 30_000 });
  await worldSays(page, 'up');
  await page.locator('.title__doors .button--primary').click();
  await page.waitForSelector('.register', { timeout: 20_000 });
  await page.locator('.register__input').first().fill('Well Found');
  await page.getByRole('button', { name: /file for an open ticket/i }).first().click();
  await page.waitForSelector('.register__phrase', { timeout: 30_000 });
  await page.getByRole('button', { name: /i have written it down/i }).first().click();
  await page.waitForSelector('.hud', { timeout: 60_000 });
  await untilPurseReads(page, ASKED_MARKS);
  const opened = await purseOnGlass(page);
  record('?marks= sets what a new captain is given', opened === ASKED_MARKS, `${opened} M on the glass`);

  await page.goto(`${site.url}?admin&marks=${ASKED_MARKS}&speed=${ASKED_SPEED}`, { waitUntil: 'load' });
  await page.waitForSelector('.admin__server, .admin--refused', { timeout: 30_000 });
  const runsAt = ((await page.locator('.admin__server dd').first().textContent().catch(() => '')) ?? '').trim();
  record('?speed= sets how fast the economy runs', runsAt === `×${ASKED_SPEED}`, `the books say ${runsAt}`);

  // --- Throughout ---------------------------------------------------------------
  const elsewhere = await page.evaluate(
    (keys) => ({
      token: localStorage.getItem(keys.deviceToken),
      callsign: localStorage.getItem(keys.callsign),
      ticket: localStorage.getItem(keys.pilotage),
    }),
    SERVER_KEYS,
  );
  record(
    'a sign-in on a real server, kept at the same address, was left alone',
    elsewhere.token === SERVER_CAPTAIN.token &&
      elsewhere.callsign === SERVER_CAPTAIN.callsign &&
      elsewhere.ticket === SERVER_CAPTAIN.ticket,
    `${elsewhere.callsign ?? 'no callsign'}, ${elsewhere.token === SERVER_CAPTAIN.token ? 'token intact' : 'token changed or gone'}`,
  );

  const outside = [...new Set(asked.filter((url) => !staysOnSite(url, site)))];
  record(
    'nothing was asked of any machine but the one serving the files',
    outside.length === 0,
    outside.length === 0 ? `${asked.length} requests, all to ${site.origin}` : outside.slice(0, 5).join(', '),
  );
  record('no WebSocket was opened', sockets.length === 0, sockets.slice(0, 3).join(', '));

  const missing = site.served.filter((entry) => entry.status >= 400);
  record(
    'every file the page asked the site for was there',
    missing.length === 0,
    missing.slice(0, 5).map((entry) => `${entry.status} ${entry.path}`).join(', '),
  );
  record('the static server could serve everything it was asked for', site.faults.length === 0, site.faults.join('; '));

  // The page's own errors, and the worker's, which arrive on the same console.
  // The second tab is refused on purpose and reports nothing of its own.
  record('the page and the worker reported no errors', problems.length === 0, problems.slice(0, 5).join(' | '));

  await context.close();
}

/** Whether an address is one of the site's own files, or data the page made itself. */
function staysOnSite(url: string, site: StaticSite): boolean {
  if (url.startsWith('data:') || url.startsWith('blob:')) return true;
  // Requests to the game server's made-up address never reach the network:
  // they are answered on the page. If one shows up here, it got out.
  if (new URL(url).hostname === SOLO_HOST) return false;
  return url.startsWith(site.url);
}

/** Wait for the title's line about the world to reach a state, and return what it says. */
async function worldSays(page: Playwright.Page, state: 'up' | 'failed'): Promise<string> {
  const line = page.locator(`.title__solo[data-world="${state}"]`);
  await line.waitFor({ timeout: 60_000 });
  return ((await line.textContent()) ?? '').trim();
}

/**
 * Wait until the world as it stands now has been written to storage.
 *
 * The page counts the worker's saves on its root element. One save finishing
 * is not enough: it may have started before the last thing that happened. Two
 * finishing means one of them started after it.
 */
async function untilKept(page: Playwright.Page): Promise<void> {
  // Something has to change for there to be a save at all. A hull in the sky
  // is written every few seconds; a page on its title is not, and has nothing
  // new to keep.
  const flying = (await page.locator('.hud').count()) > 0;
  if (!flying) return;
  const from = Number(await page.evaluate(TIMES_KEPT));
  await page.waitForFunction(`${TIMES_KEPT} >= ${from + 2}`, undefined, { timeout: 60_000 });
}

/**
 * Wait for the glass to show a purse.
 *
 * The instruments read zero from the moment they are drawn until the server
 * first says what the captain holds, so "a number is showing" is not the
 * state to wait for. This waits for the figure expected and, if it never
 * comes, returns anyway: the caller reads the glass and reports what is there.
 */
async function untilPurseReads(page: Playwright.Page, expected: number): Promise<void> {
  await page
    .waitForFunction(`${PURSE_ON_GLASS} === ${expected}`, undefined, { timeout: 20_000 })
    .catch(() => undefined);
}

async function systemOnGlass(page: Playwright.Page): Promise<string> {
  return ((await page.locator('.hud__system-name').first().textContent()) ?? '').trim();
}

async function purseOnGlass(page: Playwright.Page): Promise<number> {
  const text = (await page.locator('.hud__purse-value').first().textContent()) ?? '';
  const digits = text.replace(/[^0-9-]/g, '');
  return digits === '' ? Number.NaN : Number(digits);
}

/** What screen the page is on, for saying what was found where something else was expected. */
async function whatIsUp(page: Playwright.Page): Promise<string> {
  for (const selector of ['.boot__failure h2', '.boot__message', '.register', '.hud', '.title__plate']) {
    const found = page.locator(selector).first();
    if ((await found.count()) > 0) return `${selector}: ${((await found.textContent()) ?? '').trim().slice(0, 80)}`;
  }
  return 'nothing recognisable';
}

/**
 * Ask the server in the worker how it is stepping, and report it.
 *
 * Measured and reported, with one thing asserted: that it steps at all. How
 * close it holds to its rate depends on the machine this runs on, and a check
 * that failed on a slow one would be a finding about the machine. So the line
 * ends with what the machine is, as the page sees it: the server in the
 * worker shares its processors with the client's drawing.
 *
 * The rate is steps over time, and both come from the server: its count and
 * its own clock, read together. This used to time the two readings in the
 * page, when each answer was heard. A page that is busy drawing hears an
 * answer late, and one answer heard later than the other stretches or
 * shortens the time between them, so the room's rate read as the page's
 * delay made it: 28.9 for a room at 30.0 with the page six times slower, and
 * 31.4 for one at 30.4 on a loaded machine. What the page's clock makes of
 * the same two readings is printed beside the server's when they disagree,
 * because the figures in the docs from before this were measured that way.
 */
async function reportStepRate(page: Playwright.Page): Promise<void> {
  interface Reading {
    /** The server's clock when it counted, or nothing from a server that does not say. */
    readonly atMs: number | undefined;
    /** This page's clock when it heard. */
    readonly heardAtMs: number;
    readonly steps: number;
    readonly samples: number;
    readonly meanMs: number;
    readonly p99Ms: number;
    readonly longestGapMs: number | undefined;
  }
  const read = (): Promise<Reading | undefined> =>
    page.evaluate(async (host) => {
      const answer = await fetch(`http://${host}/metrics`);
      const report = (await answer.json()) as {
        perRoom?: {
          clients: number;
          tick: { steps: number; samples: number; meanMs: number; p99Ms: number; atMs?: number; longestGapMs?: number };
        }[];
      };
      const room = report.perRoom?.find((entry) => entry.clients > 0);
      if (!room) return undefined;
      return {
        atMs: room.tick.atMs,
        heardAtMs: performance.now(),
        steps: room.tick.steps,
        samples: room.tick.samples,
        meanMs: room.tick.meanMs,
        p99Ms: room.tick.p99Ms,
        longestGapMs: room.tick.longestGapMs,
      };
    }, SOLO_HOST);

  const name = 'the server in the worker is stepping the sky';
  const first = await read();
  if (!first) {
    record(name, false, 'no room with a captain in it was reported');
    return;
  }
  // Until the room has stepped enough more times to make a rate of it. Waited
  // on the count and not the clock, so a slow machine takes longer to answer
  // and gives the same answer.
  let last = first;
  for (let attempt = 0; attempt < 200 && last.steps - first.steps < TICK_RATE * 3; attempt += 1) {
    await page.waitForTimeout(100);
    last = (await read()) ?? last;
  }

  if (first.atMs === undefined || last.atMs === undefined || last.longestGapMs === undefined) {
    record(
      name,
      false,
      'the server\'s metrics carry no clock of their own, so its rate cannot be told from this page\'s delay in hearing it',
    );
    return;
  }

  const steps = last.steps - first.steps;
  const seconds = (last.atMs - first.atMs) / 1000;
  const rate = seconds > 0 ? steps / seconds : 0;
  const heardSeconds = (last.heardAtMs - first.heardAtMs) / 1000;
  const heardRate = heardSeconds > 0 ? steps / heardSeconds : 0;
  const machine = await machineSeen(page);
  record(
    name,
    steps > 0,
    `${rate.toFixed(1)} steps a second against ${TICK_RATE} asked, over ${seconds.toFixed(1)} s by the server's own clock` +
      (Math.abs(heardRate - rate) >= 0.5
        ? ` (${heardRate.toFixed(1)} by this page's clock, which also counts how long each answer took to be heard)`
        : '') +
      `; ${last.meanMs} ms a step on average, ${last.p99Ms} ms at the 99th percentile; ` +
      `the longest it went between two steps, of its last ${last.samples}, ${Math.round(last.longestGapMs)} ms; ` +
      `on ${describeMachine(machine)}`,
  );
}

await main();
