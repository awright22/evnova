/**
 * Which captain the client keeps on the device, by the kind of world it is in.
 *
 * This is what stands between the single-player build and a player's sign-in
 * on a real server: the two can be served from one address and so share the
 * browser's storage. The names are different for each kind of world, and this
 * checks that the client picks the right set at the right time.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as SoloModule from './solo.ts';
import { storageKeys } from './storage.ts';

type Solo = typeof SoloModule;

/** The module afresh, because what it holds is the one world registered with it. */
async function fresh(): Promise<Solo> {
  vi.resetModules();
  return import('./solo.ts');
}

/** Let the handlers already waiting on a settled promise run. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('where the client keeps a captain', () => {
  let solo: Solo;
  beforeEach(async () => {
    solo = await fresh();
  });

  it('is the server\'s set of names when no world is registered, which is every build but one', () => {
    expect(solo.soloWorld()).toBeUndefined();
    expect(solo.captainStorage()).toBe('server');
  });

  it('is the kept world\'s set once a kept world is up, and before it has said either way', async () => {
    let up!: (start: { restored: boolean; keeping: 'kept' }) => void;
    const ready = new Promise<{ restored: boolean; keeping: 'kept' }>((resolve) => {
      up = resolve;
    });
    solo.registerSoloWorld({ ready, startOver: () => Promise.resolve() });
    expect(solo.captainStorage()).toBe('kept');

    up({ restored: true, keeping: 'kept' });
    await settled();
    expect(solo.captainStorage()).toBe('kept');
  });

  it.each(['throwaway', 'nowhere'] as const)(
    'is a set of its own for a world that is not being kept (%s)',
    async (keeping) => {
      solo.registerSoloWorld({
        ready: Promise.resolve({ restored: false, keeping }),
        startOver: () => Promise.resolve(),
      });
      await settled();
      expect(solo.captainStorage()).toBe('unkept');
    },
  );

  it('stays with the kept world\'s names when the world fails to start', async () => {
    solo.registerSoloWorld({
      ready: Promise.reject(Object.assign(new Error('no'), { reason: 'broken' })),
      startOver: () => Promise.resolve(),
    });
    await settled();
    expect(solo.captainStorage()).toBe('kept');
  });
});

describe('the three sets of names', () => {
  it('share nothing, so no kind of world can touch another\'s captain', () => {
    const all: string[] = [];
    for (const whose of ['server', 'kept', 'unkept'] as const) {
      const keys = storageKeys(whose);
      all.push(keys.deviceToken, keys.callsign, keys.pilotage, keys.hints);
    }
    expect(all).toHaveLength(12);
    expect(new Set(all).size).toBe(all.length);
  });

  it('keep the names the game played against a server has always used', () => {
    // A captain signed in before this change must still be found after it.
    expect(storageKeys('server')).toEqual({
      deviceToken: 'marque.deviceToken',
      callsign: 'marque.callsign',
      pilotage: 'marque.pilotage',
      hints: 'marque.hints',
    });
  });
});

describe('why a world did not start', () => {
  it('is read from the error, and anything unrecognised is a broken world', async () => {
    const { soloFailureOf } = await fresh();
    expect(soloFailureOf({ reason: 'open-elsewhere' })).toBe('open-elsewhere');
    expect(soloFailureOf({ reason: 'unsupported' })).toBe('unsupported');
    expect(soloFailureOf({ reason: 'broken' })).toBe('broken');
    expect(soloFailureOf(new Error('anything'))).toBe('broken');
    expect(soloFailureOf(undefined)).toBe('broken');
  });
});
