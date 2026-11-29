/**
 * The single-player build's entry point, in place of the client's own.
 *
 * Starts the game server in a worker, puts the link to it behind `fetch` and
 * `WebSocket` for the one address the client is built to call, and then loads
 * the client. The order matters: the Colyseus client keeps the `WebSocket` it
 * finds when its module is evaluated, so the client is imported dynamically,
 * after the replacement is in.
 *
 * Nothing waits for the world to be up. The client draws its title at once,
 * and whatever it asks before the world is ready is answered when it is.
 */

import { registerSoloWorld } from '@marque/client/src/solo.ts';

import { installSolo } from './page.ts';
import { SoloError, type SoloOptions } from './protocol.ts';
import { connectWorker, failedLink, fromWorker, type WorkerLink } from './workerLink.ts';

/**
 * Options from the page's address, for trying things that are slow to reach.
 *
 * `?marks=250000` gives a new captain that many Marks instead of the usual
 * opening purse. `?speed=20` runs the economy that many times faster than the
 * clock. Both apply to the world as it runs on this visit; `marks` only
 * matters when a captain is first entered.
 *
 * `?keep=off` makes a throwaway world for this visit: new, kept nowhere, and
 * gone when the page closes. The world already kept in the browser is left
 * alone and is there again on the next visit without the option.
 */
function optionsFrom(search: string): SoloOptions {
  const asked = new URLSearchParams(search);
  const whole = (name: string): number | undefined => {
    const value = Number(asked.get(name) ?? Number.NaN);
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  };
  const positive = (name: string): number | undefined => {
    const value = Number(asked.get(name) ?? Number.NaN);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };

  const startingMarks = whole('marks');
  const timeScale = positive('speed');
  return {
    ...(startingMarks !== undefined ? { startingMarks } : {}),
    ...(timeScale !== undefined ? { timeScale } : {}),
    ...(asked.get('keep') === 'off' ? { keep: false } : {}),
  };
}

/** Start the worker and tell it to start the world, or say why that could not be done. */
function startWorld(): WorkerLink {
  try {
    const worker = new Worker(new URL('./worker/main.ts', import.meta.url), {
      type: 'module',
      name: 'marque-world',
    });
    return connectWorker(fromWorker(worker), optionsFrom(location.search));
  } catch (error) {
    // The browser refused to make the worker: it does in a frame it has
    // sandboxed, for one. The client is still loaded, on a link that fails,
    // so that it says so on the screen it has for a world that will not start.
    const why = error instanceof Error ? error.message : String(error);
    return failedLink(new SoloError('unsupported', `this browser would not start the world's worker: ${why}`));
  }
}

const link = startWorld();
installSolo(link);

registerSoloWorld({
  ready: link.ready,
  startOver: () => link.erase(),
});

// How many times the world has been written to storage on this visit, on the
// page where anything can read it: a person looking in the inspector, or the
// scripted check, which waits for it to move before reloading the page.
let kept = 0;
link.onKept(() => {
  kept += 1;
  document.documentElement.dataset.worldKept = String(kept);
});

// The worker saves as the world changes. This catches what changed in the
// last moment before the page is put away, which is the one event a browser
// reliably delivers when a tab is closed or switched from.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void link.save().catch(() => undefined);
});

// Ask the browser not to clear the saved world when the device runs short of
// space. It may say no, and then the world is kept on the browser's terms.
void navigator.storage?.persist?.().catch(() => undefined);

await import('@marque/client/src/main.tsx');
