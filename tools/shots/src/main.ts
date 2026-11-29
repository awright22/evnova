/**
 * Screenshot harness.
 *
 * Builds the client, starts the game server and a static preview of the build,
 * then captures every screen in `screens.ts` to `artifacts/shots/`, with a
 * manifest describing what each file is.
 *
 * Look and motion cannot be judged from code: this is how they get judged.
 *
 *   pnpm shots
 *   pnpm shots -- --only boot-linked --viewport 1920x1080
 *   pnpm shots -- --phone             every screen as a phone held sideways sees it
 *   pnpm shots -- --phone --viewport 640x360
 */

import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// Type-only: erased at build time, so Playwright stays an optional runtime
// dependency that the harness imports dynamically and degrades without.
import type * as Playwright from 'playwright';

import { findChromium, LAUNCH_ARGS, PHONE } from './browser.ts';
import { SCREENS, type Screen } from './screens.ts';
import { sleep, start, waitForHttp, type ManagedProcess } from './processes.ts';
import { requirePortFree, storageKeys, type StorageKeys } from '@marque/harness';
import { runSeed } from '@marque/harness/seed';

/** Where the client keeps a captain, in the build these captures are of. */
const CLIENT_KEYS = storageKeys('server');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../../..');

interface Options {
  outDir: string;
  viewport: { width: number; height: number };
  scale: number;
  /** Capture as a phone: a touch screen, which is what makes the client draw its helm on the glass. */
  phone: boolean;
  only: string | undefined;
  serverPort: number;
  previewPort: number;
  keepBuild: boolean;
}

/**
 * Arguments after the runner's own. `pnpm run x -- --flag` forwards the bare
 * `--` separator too, and Node's parseArgs reads it as end-of-options, so it is
 * dropped here.
 */
function cliArgs(): string[] {
  return process.argv.slice(2).filter((arg) => arg !== '--');
}

function parseOptions(): Options {
  const { values } = parseArgs({
    args: cliArgs(),
    options: {
      out: { type: 'string' },
      viewport: { type: 'string' },
      scale: { type: 'string' },
      phone: { type: 'boolean', default: false },
      only: { type: 'string' },
      'server-port': { type: 'string', default: '2577' },
      'preview-port': { type: 'string', default: '4173' },
      'keep-build': { type: 'boolean', default: false },
    },
  });

  // A phone has its own defaults, and its own folder: its pictures are of
  // the same screens under the same names, and must not replace the others.
  const phone = values.phone === true;
  const kind = phone ? PHONE_DEFAULTS : DESKTOP_DEFAULTS;

  const match = /^(\d+)x(\d+)$/.exec(values.viewport ?? kind.viewport);
  if (!match) throw new Error(`--viewport must look like ${kind.viewport}`);

  return {
    outDir: resolve(REPO_ROOT, values.out ?? kind.out),
    viewport: { width: Number(match[1]), height: Number(match[2]) },
    scale: Number(values.scale ?? kind.scale),
    phone,
    only: values.only,
    serverPort: Number(values['server-port']),
    previewPort: Number(values['preview-port']),
    keepBuild: values['keep-build'] === true,
  };
}

const DESKTOP_DEFAULTS = { out: 'artifacts/shots', viewport: '1440x900', scale: '2' } as const;

/** A phone held sideways, unless the run names another size for it. */
const PHONE_DEFAULTS = {
  out: 'artifacts/shots-phone',
  viewport: `${PHONE.viewport.width}x${PHONE.viewport.height}`,
  scale: String(PHONE.deviceScaleFactor),
} as const;

/** What makes a page a phone's, for the browser, whatever size it is given. */
const PHONE_CONTEXT = { hasTouch: PHONE.hasTouch, isMobile: PHONE.isMobile } as const;

async function main(): Promise<void> {
  const options = parseOptions();

  const playwright = await importPlaywright();
  if (!playwright) return;

  // `--only` takes one name or a comma-separated list, so a change to two
  // screens does not mean recapturing all of them.
  const wanted = (options.only ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');

  const screens = wanted.length > 0
    ? SCREENS.filter((screen) => wanted.includes(screen.name))
    : SCREENS;

  if (screens.length === 0) {
    throw new Error(
      `no screen named "${options.only ?? ''}". Known: ${SCREENS.map((s) => s.name).join(', ')}`,
    );
  }

  const unknown = wanted.filter((name) => !SCREENS.some((screen) => screen.name === name));
  if (unknown.length > 0) {
    throw new Error(
      `no screen named "${unknown.join('", "')}". ` +
        `Known: ${SCREENS.map((s) => s.name).join(', ')}`,
    );
  }

  // Clear only what is about to be recaptured: wiping the directory on a
  // `--only` run threw away every other screen, so a single-screen run left
  // the gallery with one picture in it.
  if (wanted.length === 0) {
    await rm(options.outDir, { recursive: true, force: true });
  } else {
    // And its frames, where it is a sequence: a run that keeps five frames
    // must not leave the last three of an older run of eight beside them.
    const there = await readdir(options.outDir).catch(() => [] as string[]);
    for (const screen of screens) {
      await rm(resolve(options.outDir, `${screen.name}.png`), { force: true });
      for (const file of there) {
        if (file.startsWith(`${screen.name}-`) && /^-\d{2}\.png$/.test(file.slice(screen.name.length))) {
          await rm(resolve(options.outDir, file), { force: true });
        }
      }
    }
  }
  await mkdir(options.outDir, { recursive: true });

  const processes: ManagedProcess[] = [];

  try {
    // 1. Build the client against the capture server's address, so the
    //    captured interface is the production build, not the dev server.
    if (!options.keepBuild) {
      console.log('Building client...');
      const build = start(
        'client build',
        'pnpm',
        ['--filter', '@marque/client', 'run', 'build'],
        {
          cwd: REPO_ROOT,
          env: { MARQUE_SERVER_URL: `ws://127.0.0.1:${options.serverPort}` },
        },
      );
      const code = await new Promise<number>((done) =>
        build.child.on('exit', (exit) => done(exit ?? 1)),
      );
      if (code !== 0) throw new Error(`client build failed:\n${build.output()}`);
    }

    // A throwaway database, so a capture never depends on what an earlier
    // run left behind. Accounts opened here are gone when the server exits.
    const scratchDb = resolve(options.outDir, 'capture.db');
    await rm(scratchDb, { force: true });
    await rm(`${scratchDb}-wal`, { force: true });
    await rm(`${scratchDb}-shm`, { force: true });
    const worldEnv = {
      PORT: String(options.serverPort),
      NODE_ENV: 'development',
      DATABASE_URL: scratchDb,
      // Enough to build with. Several screens are of the Yard and the
      // Moorings, and a captain on a new captain's float can only ever be
      // photographed looking at a bill they cannot pay.
      STARTING_MARKS: '4000000',
      // One screen is the admin page, which is shut unless the server was
      // told whose it is. Named here rather than per screen: the server is
      // started once for the whole run, so every screen shares its
      // configuration, and a callsign nobody is seeded as opens nothing.
      ADMIN_CALLSIGNS: 'Harbourmaster',
    };

    // Every screen that names a captain must name a different one. A
    // callsign is unique on the Register, so the second screen to ask for
    // one is refused at sign-up and lands on the Register instead of the
    // sky — which reads as a selector timeout three screens later and says
    // nothing about why.
    const claimed = new Map<string, string>();
    for (const screen of screens) {
      const names = [
        ...(screen.seed ? [screen.seed.callsign] : []),
        ...(screen.companions ?? []).map((companion) => companion.seed.callsign),
        ...(() => {
          const asked = new URLSearchParams((screen.path ?? '').split('?')[1] ?? '').get(
            'callsign',
          );
          return asked === null ? [] : [asked];
        })(),
      ];
      for (const name of names) {
        const taken = claimed.get(name.toLowerCase());
        if (taken !== undefined && taken !== screen.name) {
          throw new Error(
            `"${name}" is named by both ${taken} and ${screen.name}; a callsign is unique`,
          );
        }
        claimed.set(name.toLowerCase(), screen.name);
      }
    }

    // 2. Captains with a history, for the screens that only exist once
    //    something has already happened — a chain's last choice is not
    //    posted to anybody who has not run six beats of it. Written before
    //    the server opens the file, with the environment the server will
    //    read, so the seeded world is the one the game would have made.
    const specs = screens.flatMap((screen) => [
      // Companions first: a convoy's invitation names a captain, and the
      // captain has to exist before anybody can name them.
      ...(screen.companions ?? []).map((companion) => companion.seed),
      ...(screen.seed ? [screen.seed] : []),
    ]);
    const tokens = new Map<string, string>();
    if (specs.length > 0) {
      console.log(`Seeding ${specs.length} captain(s)...`);
      for (const [callsign, token] of Object.entries(await runSeed(specs, worldEnv))) {
        tokens.set(callsign, token);
      }
    }

    // 3. Game server, on its own port so a running dev server is untouched,
    // and on a throwaway database so a capture never depends on what an
    // earlier run left behind. Accounts opened here are gone when it exits.
    // Refuse to start against ports an earlier run left behind. The verify
    // harnesses have done this since M2; this one did not, so a stale
    // preview from a killed run turned into a forty-five second timeout
    // and a stack trace about `matchmake` rather than one sentence naming
    // the port.
    await requirePortFree(options.serverPort, 'a game server');
    await requirePortFree(options.previewPort, 'a client preview');

    console.log('Starting game server...');
    const server = start('game server', 'pnpm', ['exec', 'tsx', 'src/main.ts'], {
      cwd: resolve(REPO_ROOT, 'packages/server'),
      env: worldEnv,
    });
    processes.push(server);
    await waitForHttp(server, `http://127.0.0.1:${options.serverPort}/matchmake/`);

    // 4. Static preview of the built client.
    console.log('Starting client preview...');
    const preview = start(
      'client preview',
      'pnpm',
      [
        'exec',
        'vite',
        'preview',
        '--port',
        String(options.previewPort),
        '--strictPort',
        // IPv4, explicitly: vite otherwise binds `localhost`, which
        // resolves to ::1 first on some machines, and every harness
        // here then waits on 127.0.0.1 for a server already running
        // on the other stack. See `tools/verify/src/harness.ts`.
        '--host',
        '127.0.0.1',
      ],
      { cwd: resolve(REPO_ROOT, 'packages/client') },
    );
    processes.push(preview);
    const baseUrl = `http://127.0.0.1:${options.previewPort}`;
    await waitForHttp(preview, baseUrl);

    // 5. Capture.
    const executablePath = findChromium();
    const browser = await playwright.chromium.launch({
      args: [...LAUNCH_ARGS],
      ...(executablePath ? { executablePath } : {}),
    });

    const captured: { name: string; file: string; description: string }[] = [];

    /** Screens the run could not take, reported at the end. */

    const missed: { name: string; why: string }[] = [];

    // Bot traffic, so flight captures show a system with other hulls in it
    // rather than one ship alone.
    const wantBots = Math.max(0, ...screens.map((screen) => screen.bots ?? 0));
    let bots: ManagedProcess | undefined;
    if (wantBots > 0) {
      console.log(`Flying ${wantBots} bot(s) for traffic...`);
      bots = start(
        'bot traffic',
        'pnpm',
        [
          'exec', 'tsx', 'tools/bot/src/main.ts',
          '--bots', String(wantBots),
          '--seconds', '600',
          '--brain', 'wander',
          '--endpoint', `ws://127.0.0.1:${options.serverPort}`,
          '--quiet',
        ],
        { cwd: REPO_ROOT },
      );
      processes.push(bots);
      // Give them time to join and spread out.
      await sleep(6000);
    }

    try {
      for (const screen of screens) {
        const token = screen.seed ? tokens.get(screen.seed.callsign) : undefined;
        if (screen.seed && token === undefined) {
          throw new Error(`no device token was seeded for "${screen.seed.callsign}"`);
        }

        // Bring any companions online first and leave them there: a screen
        // about two captains cannot be photographed from one page.
        //
        // Inside the same reporting as the capture itself: a companion that
        // cannot be brought up is one screen lost, not the run.
        const held: Playwright.BrowserContext[] = [];
        let companionsUp = true;
        try {
          for (const companion of screen.companions ?? []) {
            const theirToken = tokens.get(companion.seed.callsign);
            if (theirToken === undefined) {
              throw new Error(`no device token was seeded for "${companion.seed.callsign}"`);
            }
            // Only the ones with something to do need a browser at all.
            if (!companion.act) continue;
            held.push(
              await openCompanion(browser, baseUrl, companion.seed.callsign, theirToken, companion.act, options),
            );
          }
        } catch (error) {
          companionsUp = false;
          const why = error instanceof Error ? error.message.split('\n')[0]! : String(error);
          missed.push({ name: screen.name, why: `a companion did not come up: ${why}` });
          console.warn(`  ! ${screen.name} was not captured: ${missed.at(-1)?.why ?? ''}`);
          for (const context of held) await context.close();
        }
        if (!companionsUp) continue;

        // A gunner for this screen alone, if it asked for one. Spawned here
        // rather than with the traffic so nothing else in the run is being
        // shot at, and stopped in the same `finally` the companions are.
        let gunner: ManagedProcess | undefined;
        if (screen.gunner) {
          gunner = start(
            `gunner for ${screen.name}`,
            'pnpm',
            [
              'exec', 'tsx', 'tools/bot/src/main.ts',
              '--bots', '1',
              '--seconds', '600',
              '--brain', 'hunter',
              '--hunt', screen.gunner.hunt,
              '--system', screen.gunner.system,
              '--draught', screen.gunner.draught,
              '--endpoint', `ws://127.0.0.1:${options.serverPort}`,
              '--quiet',
            ],
            { cwd: REPO_ROOT },
          );
          // Long enough to join and find its mark, which it waits for.
          await sleep(4000);
        }

        // A screen that cannot be captured is reported and the run goes on.
        // A capture run is twenty minutes of flying; losing the other
        // twenty-nine screens because one of them did not find anybody to
        // shoot at is not a trade worth making.
        let file: string | undefined;
        try {
          file = await capture(browser, baseUrl, screen, options, token);
        } catch (error) {
          missed.push({
            name: screen.name,
            why: error instanceof Error ? error.message.split('\n')[0]! : String(error),
          });
          console.warn(`  ! ${screen.name} was not captured: ${missed.at(-1)?.why ?? ''}`);
          // A screen with a gunner of its own failed for a reason that is in
          // the gunner's log and nowhere else.
          if (gunner) console.warn(gunner.output().split('\n').slice(-12).join('\n'));
        } finally {
          for (const context of held) await context.close();
          if (gunner) await gunner.stop();
        }
        if (file === undefined) continue;
        captured.push({ name: screen.name, file, description: screen.description });
        console.log(`  captured ${screen.name}`);
      }
    } finally {
      await browser.close();
    }

    const manifest = {
      capturedAt: new Date().toISOString(),
      viewport: options.viewport,
      deviceScaleFactor: options.scale,
      phone: options.phone,
      screens: captured,
    };
    await writeFile(
      resolve(options.outDir, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );

    console.log(`\n${captured.length} screen(s) captured to ${options.outDir}`);
    if (missed.length > 0) {
      const known = new Map(
        SCREENS.filter((screen) => screen.knownMiss !== undefined).map(
          (screen) => [screen.name, screen.knownMiss!] as const,
        ),
      );
      const fresh = missed.filter((miss) => !known.has(miss.name));

      for (const miss of missed.filter((each) => known.has(each.name))) {
        console.warn(`${miss.name}: not captured, as expected — ${known.get(miss.name) ?? ''}`);
      }
      if (fresh.length > 0) {
        console.warn(`${fresh.length} not captured:`);
        for (const miss of fresh) console.warn(`  ${miss.name}: ${miss.why}`);
        process.exitCode = 1;
      }
    }
  } finally {
    await Promise.allSettled(processes.map((proc) => proc.stop()));
  }
}

/**
 * Another captain, online and left there.
 *
 * Returns its context so the caller can close it once the capture is taken:
 * a companion held open past its screen would still be standing at the berth
 * when the next one is photographed.
 */
async function openCompanion(
  browser: Playwright.Browser,
  baseUrl: string,
  callsign: string,
  deviceToken: string,
  act: (page: Playwright.Page) => Promise<void>,
  options: Options,
): Promise<Playwright.BrowserContext> {
  const context = await browser.newContext({
    viewport: options.viewport,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    ...(options.phone ? PHONE_CONTEXT : {}),
  });
  const page = await context.newPage();
  await page.addInitScript(
    ([name, token, keys]: [string, string, StorageKeys]) => {
      try {
        localStorage.setItem(keys.callsign, name);
        localStorage.setItem(keys.deviceToken, token);
      } catch {
        // Storage disabled: this captain stays on the Register, and the
        // screen that wanted them says so rather than lying about it.
      }
    },
    [callsign, deviceToken, CLIENT_KEYS] as [string, string, StorageKeys],
  );

  // Straight in as them, with the harness seam on.
  //
  // A bare URL lands on the title screen, which is right for a person and
  // wrong for a companion: it waited at a door it was never going to press
  // and took the whole run down with it. And without `harness=1` the page
  // publishes no room, so a companion asked to fly — to find a mark, turn
  // onto it and shoot — read nothing, returned at once, and fired not one
  // round. That is the whole of why the write-off capture failed fourteen
  // times: its gunner's eyes were never switched on.
  await page.goto(
    `${baseUrl}/?harness=1&callsign=${encodeURIComponent(callsign)}`,
    { waitUntil: 'networkidle' },
  );
  await act(page);
  return context;
}

/**
 * Everything a captain can have been told, for the storage a capture starts
 * with. Listed rather than imported because this file is typechecked for
 * Node and the client's own list is a browser module; the test beside the
 * client keeps the two honest.
 */
const EXPERIENCED = [
  'fly', 'land', 'buy', 'jump', 'sell', 'yard', 'bourse',
  'staple', 'moorings', 'factor', 'chart', 'offers', 'convoy',
  'register', 'range', 'boarding',
] as const;

/**
 * How far the page reaches past the window, down and across.
 *
 * A capture is taken by a browser that hides its scrollbars, so a picture
 * cannot show that a screen scrolls: one that was meant to fit and is a
 * pixel too tall looks exactly right in it. So it is measured and said. A
 * string, because these tools are typed for Node and this runs in the page.
 */
const HOW_FAR_THE_PAGE_REACHES = `(() => {
  const root = document.getElementById('root');
  if (!root) return null;
  return { down: root.scrollHeight - root.clientHeight, across: root.scrollWidth - root.clientWidth };
})()`;

async function capture(
  browser: Playwright.Browser,
  baseUrl: string,
  screen: Screen,
  options: Options,
  /** A seeded captain's device token, for a screen that joins as one. */
  deviceToken?: string,
): Promise<string> {
  const context = await browser.newContext({
    viewport: screen.viewport ?? options.viewport,
    deviceScaleFactor: options.scale,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
    ...(options.phone ? PHONE_CONTEXT : {}),
  });

  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  try {
    // A seeded captain's credentials, put where the client keeps its own, so
    // the page joins as them rather than opening a new account. Set before
    // the first navigation, because the client reads storage as it boots.
    if (deviceToken !== undefined && screen.seed) {
      const callsign = screen.seed.callsign;
      await page.addInitScript(
        ([name, token, keys]: [string, string, StorageKeys]) => {
          try {
            localStorage.setItem(keys.callsign, name);
            localStorage.setItem(keys.deviceToken, token);
          } catch {
            // Storage disabled: the capture lands on the Register and says so.
          }
        },
        [callsign, deviceToken, CLIENT_KEYS] as [string, string, StorageKeys],
      );
    }

    // Every capture but the two about the notes is taken as a captain who
    // has already been told: ticket confirmed, every hint settled. A fresh
    // browser context has empty storage, so without this a first-time note
    // would sit over every screen in the run.
    if (screen.teaching !== true) {
      await page.addInitScript(
        ([hints, keys]: [readonly string[], StorageKeys]) => {
          try {
            localStorage.setItem(keys.pilotage, JSON.stringify({ done: hints, confirmed: true }));
            localStorage.setItem(keys.hints, JSON.stringify(hints));
          } catch {
            // Storage disabled: the notes show, which the capture will say.
          }
        },
        [EXPERIENCED, CLIENT_KEYS] as [readonly string[], StorageKeys],
      );
    }

    if (screen.setup) await screen.setup(page);

    await page.goto(`${baseUrl}${screen.path ?? '/'}`, { waitUntil: 'networkidle' });
    if (screen.settle) {
      try {
        await page.waitForSelector(screen.settle, {
          timeout: screen.settleTimeoutMs ?? 20_000,
        });
      } catch (error) {
        // A selector timeout names the selector and nothing else. What the
        // page is actually showing is the only thing that explains it, and
        // a screen that never settled is photographed anyway so there is
        // something to look at.
        const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 400);
        await page
          .screenshot({ path: resolve(options.outDir, `${screen.name}-stuck.png`) })
          .catch(() => undefined);
        throw new Error(
          `${screen.name} never settled on "${screen.settle}".\nOn screen:\n${body}`,
          { cause: error },
        );
      }
    }
    // And on the sky, where there is one: see `skyIsUp`.
    await skyIsUp(page, screen.name);
    // Settle first, then act: the ship has to exist before it can be flown.
    if (screen.settleMs) await sleep(screen.settleMs);
    if (screen.act) {
      await page.focus('body');
      try {
        await screen.act(page);
      } catch (error) {
        // Photographed on the way out, the same as a settle that never
        // came. `posted` failed inside its act in this cycle — sixty
        // seconds of firing and then a timeout on `.hud__posted` — and
        // left no picture at all, because only a settle failure was being
        // photographed. The act is where most of the interesting failures
        // are: the screen is up, and something it was asked to do did not
        // happen.
        const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 400);
        await page
          .screenshot({ path: resolve(options.outDir, `${screen.name}-stuck.png`) })
          .catch(() => undefined);
        const why = error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error);
        throw new Error(`${screen.name} could not be driven: ${why}\nOn screen:\n${body}`, {
          cause: error,
        });
      }
    }

    let file = `${screen.name}.png`;
    if (screen.cast) {
      // A recording, for motion that is over before this machine could
      // photograph it. See `Screen.cast`.
      const frames = await record(page, screen.name, screen.cast.through);
      const count = Math.min(screen.cast.count, frames.length);
      for (let i = 0; i < count; i++) {
        // Evenly through what was recorded, first and last included.
        const at = count === 1 ? 0 : Math.round((i * (frames.length - 1)) / (count - 1));
        const frame = `${screen.name}-${String(i + 1).padStart(2, '0')}.png`;
        await writeFile(resolve(options.outDir, frame), frames[at]!);
        if (i === 0) file = frame;
      }
      if (count < screen.cast.count) {
        console.warn(
          `  ! ${screen.name}: the recording held ${frames.length} frame(s) of it, ` +
            `so ${count} were kept and not ${screen.cast.count}`,
        );
      }
    } else if (screen.frames) {
      await skyIsUp(page, screen.name);
      // A run of frames, for motion. The act above has set it going; this
      // follows it through.
      for (let i = 0; i < screen.frames.count; i++) {
        const frame = `${screen.name}-${String(i + 1).padStart(2, '0')}.png`;
        await page.screenshot({ path: resolve(options.outDir, frame) });
        if (i === 0) file = frame;
        if (i + 1 < screen.frames.count) await sleep(screen.frames.everyMs);
      }
    } else {
      await skyIsUp(page, screen.name);
      await page.screenshot({
        path: resolve(options.outDir, file),
        fullPage: screen.fullPage === true,
      });
    }

    const reach = await page.evaluate<{ down: number; across: number } | null>(
      HOW_FAR_THE_PAGE_REACHES,
    );
    if (reach === null) {
      console.warn(`  ! ${screen.name}: the page has no #root, so whether it scrolls was not measured`);
    } else if (reach.down > 0 || reach.across > 0) {
      console.log(
        `    ${screen.name} is larger than the window: ${reach.down} px down, ${reach.across} px across`,
      );
    }

    return file;
  } finally {
    if (consoleErrors.length > 0) {
      // Not fatal to the capture, but the spec forbids raw error text and
      // unhandled failures, so they must be visible in the run output.
      //
      // In the `finally`, not after the screenshot: a screen that never
      // settled throws before it, and that is exactly the screen whose
      // console errors explain why.
      console.warn(`  ! ${screen.name} logged ${consoleErrors.length} console error(s):`);
      for (const error of consoleErrors.slice(0, 5)) console.warn(`    ${error}`);
    }
    await context.close();
  }
}

/**
 * Wait for a flight view to have finished opening, if one is on the page.
 *
 * The flight view comes up from behind a cover — white out of a lane, an
 * iris off a berth, the dark onto the link — and the cover is held shut
 * until the sky behind it has been drawn, which under software
 * rasterisation is a second or two. `.hud` is on the page from the moment
 * the view is mounted, so a capture that settled on it and took its picture
 * was photographing the cover. Waited for on the page's own state: the
 * cover says when it has been let go, and its opacity says when it has gone.
 *
 * A page with no flight view on it has nothing to wait for and is not kept.
 */
async function skyIsUp(page: Playwright.Page, name: string): Promise<void> {
  const up = await page
    .waitForFunction(
      () => {
        const doc = (globalThis as unknown as {
          document: { querySelector(selector: string): unknown };
          getComputedStyle(element: unknown): { opacity: string };
        });
        const cover = doc.document.querySelector('.flight__entry') as
          | { classList: { contains(name: string): boolean } }
          | null;
        if (cover === null) return true;
        return cover.classList.contains('flight__entry--open')
          && Number(doc.getComputedStyle(cover).opacity) < 0.02;
      },
      undefined,
      { timeout: 30_000 },
    )
    .then(() => true, () => false);
  if (!up) {
    throw new Error(
      `${name}: the flight view is on the page and never finished opening, so there is no sky to photograph`,
    );
  }
}

/**
 * Record what the page draws while `through` runs, and hand back the frames
 * from the moment it says the thing began.
 *
 * The browser's own screencast: each frame is one it has just composited,
 * sent as it is made, so recording costs the page nothing it was not doing
 * and does not wait on a round trip the way a screenshot does. Chromium
 * only, like the rest of this tool; anything else is told so.
 */
async function record(
  page: Playwright.Page,
  name: string,
  through: (page: Playwright.Page, from: () => void) => Promise<void>,
): Promise<Buffer[]> {
  const cdp = await page
    .context()
    .newCDPSession(page)
    .catch((error: unknown) => {
      throw new Error(
        `${name}: a recording needs the browser's own protocol, and this one would not open it`,
        { cause: error },
      );
    });

  const frames: Buffer[] = [];
  let began: number | undefined;
  cdp.on('Page.screencastFrame', (event) => {
    frames.push(Buffer.from(event.data, 'base64'));
    // Unacknowledged, the browser sends no more.
    void cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => undefined);
  });

  const viewport = page.viewportSize();
  await cdp.send('Page.startScreencast', {
    format: 'png',
    everyNthFrame: 1,
    // The page's own size. Twice the density is four times the pixels for
    // the browser to encode on every frame it draws, and this is of motion.
    ...(viewport ? { maxWidth: viewport.width, maxHeight: viewport.height } : {}),
  });
  try {
    await through(page, () => {
      began ??= frames.length;
    });
  } finally {
    await cdp.send('Page.stopScreencast').catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }

  if (began === undefined) {
    throw new Error(`${name}: the recording was never told when its subject began`);
  }
  const kept = frames.slice(began);
  if (kept.length < 2) {
    throw new Error(
      `${name}: the recording holds ${kept.length} frame(s) from when its subject began ` +
        `(${frames.length} in all), which is not a sequence of anything`,
    );
  }
  return kept;
}

/** Playwright is optional: a clear message beats a module-not-found stack. */
async function importPlaywright(): Promise<typeof Playwright | undefined> {
  try {
    return await import('playwright');
  } catch {
    console.error(
      [
        'pnpm shots needs Playwright and a Chromium build.',
        '',
        'Install them once:',
        '  pnpm --filter @marque/shots exec playwright install chromium',
        '',
        'Or point the harness at an existing Chromium:',
        '  MARQUE_CHROMIUM=/path/to/chrome pnpm shots',
      ].join('\n'),
    );
    process.exitCode = 1;
    return undefined;
  }
}

await main();
