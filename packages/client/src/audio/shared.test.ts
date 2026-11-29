import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Volumes } from './mix.ts';

/**
 * The least of an audio context that the mix touches: gain nodes that keep
 * the level they were last set to, and a clock.
 */
class FakeGain {
  readonly gain = {
    value: 1,
    setTargetAtTime(this: { value: number }, level: number): void {
      this.value = level;
    },
  };
  connect(): void {
    // Wired to nothing: only the levels are read.
  }
}

class FakeContext {
  static built = 0;
  readonly destination = {};
  readonly currentTime = 0;
  readonly state = 'running';
  readonly gains: FakeGain[] = [];
  constructor() {
    FakeContext.built += 1;
  }
  createGain(): FakeGain {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }
}

const QUIET: Volumes = { master: 0.2, music: 0, effects: 0.4, interface: 0.1 };

describe('the one mix', () => {
  beforeEach(() => {
    FakeContext.built = 0;
    vi.resetModules();
    vi.stubGlobal('AudioContext', FakeContext);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is not built by being told the volumes', async () => {
    const { existingMix, setMixVolumes } = await import('./shared.ts');
    setMixVolumes(QUIET);
    expect(existingMix()).toBeUndefined();
    expect(FakeContext.built).toBe(0);
  });

  it('is built at the volumes the captain already has set', async () => {
    // Settings are applied before any mix exists. The volumes used to be
    // given only to a mix that did, so one built later sat at the defaults
    // until a slider was next moved, and music turned off came back on
    // every time the page was opened.
    const { setMixVolumes, sharedMix } = await import('./shared.ts');
    setMixVolumes(QUIET);
    const mix = sharedMix();
    expect(mix.currentVolumes).toEqual(QUIET);
    const context = mix.context as unknown as FakeContext;
    // Master first, then the three buses, in the order the mix makes them.
    expect(context.gains.map((node) => node.gain.value)).toEqual([0.2, 0, 0.4, 0.1]);
  });

  it('takes a change of volumes once it is built, and stays one mix', async () => {
    const { setMixVolumes, sharedMix } = await import('./shared.ts');
    const mix = sharedMix();
    setMixVolumes(QUIET);
    expect(sharedMix()).toBe(mix);
    expect(mix.currentVolumes).toEqual(QUIET);
    expect(FakeContext.built).toBe(1);
  });
});
