/**
 * Keeping a phone's screen on while she is being flown.
 *
 * A phone dims and then locks a screen nobody has touched for half a minute
 * or so. A hull being taken in by a berth's helm is flown for longer than
 * that with no hand on her, and a captain watching the approach would have
 * the glass go dark half way. So the flight view asks for the screen to be
 * kept on, where the helm is on the glass, and gives it back when it goes.
 *
 * Asked for and never relied on. A browser without the means, or one that
 * says no (it may, on a low battery), is left exactly as it was.
 */

/** Ask for the screen to be kept on from now. Returns the function that stops asking. */
export function keepScreenOn(): () => void {
  let stopped = false;
  let held: WakeLockSentinel | undefined;
  /** A request is out and not yet answered. Two at once would leave the first lock held by nobody. */
  let asking = false;

  const ask = (): void => {
    if (stopped || asking || held !== undefined) return;
    try {
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
      asking = true;
      navigator.wakeLock.request('screen').then(
        (lock) => {
          asking = false;
          if (stopped) {
            void lock.release().catch(() => undefined);
            return;
          }
          held = lock;
          // The browser takes it back by itself when the page is put away.
          lock.addEventListener('release', () => {
            if (held === lock) held = undefined;
          });
        },
        () => {
          asking = false;
        },
      );
    } catch {
      // No such thing here.
      asking = false;
    }
  };

  // And it has to be asked for again each time the page comes back.
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') ask();
  };
  document.addEventListener('visibilitychange', onVisible);
  ask();

  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVisible);
    const lock = held;
    held = undefined;
    if (lock) void lock.release().catch(() => undefined);
  };
}
