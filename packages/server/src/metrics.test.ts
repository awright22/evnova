import { describe, expect, it } from 'vitest';

import { TickMetrics } from './metrics.ts';

/** One step's length at the rate a room steps, to the nearest millisecond. */
const STEP_MS = 33;

describe('TickMetrics', () => {
  it('counts steps and says when it was read, by the clock it was given', () => {
    const tick = new TickMetrics();
    for (let i = 0; i < 90; i += 1) tick.record(0.1, 1000 + i * STEP_MS);

    const read = tick.stats(4000);
    expect(read.steps).toBe(90);
    expect(read.atMs).toBe(4000);
  });

  it('gives a rate from two readings that does not depend on who is asking', () => {
    const tick = new TickMetrics();
    for (let i = 0; i < 30; i += 1) tick.record(0.1, i * STEP_MS);
    const first = tick.stats(1000);
    for (let i = 30; i < 120; i += 1) tick.record(0.1, i * STEP_MS);
    const last = tick.stats(4000);

    const stepsASecond = (last.steps - first.steps) / ((last.atMs - first.atMs) / 1000);
    expect(stepsASecond).toBe(30);
  });

  it('reports the longest it went between two steps, which a rate hides', () => {
    const tick = new TickMetrics();
    let at = 0;
    for (let i = 0; i < 30; i += 1) tick.record(0.1, (at += STEP_MS));
    // Nothing for half a second, then five steps made up at once.
    at += 500;
    for (let i = 0; i < 5; i += 1) tick.record(0.1, at);
    for (let i = 0; i < 30; i += 1) tick.record(0.1, (at += STEP_MS));

    expect(tick.stats(at).longestGapMs).toBe(500);
  });

  it('counts no gap before the first step, and none across a reset', () => {
    const tick = new TickMetrics();
    tick.record(0.1, 5000);
    expect(tick.stats(5000).longestGapMs).toBe(0);

    tick.record(0.1, 5000 + STEP_MS);
    tick.reset();
    tick.record(0.1, 90_000);
    const read = tick.stats(90_000);
    expect(read.steps).toBe(1);
    expect(read.longestGapMs).toBe(0);
  });

  it('forgets a gap once the window has gone past it', () => {
    const tick = new TickMetrics();
    let at = 0;
    tick.record(0.1, at);
    tick.record(0.1, (at += 900));
    expect(tick.stats(at).longestGapMs).toBe(900);

    // The window is 4096 steps; this is more than that many in step.
    for (let i = 0; i < 5000; i += 1) tick.record(0.1, (at += STEP_MS));
    expect(tick.stats(at).longestGapMs).toBe(STEP_MS);
  });

  it('reads as empty before any step, with a clock still on it', () => {
    const read = new TickMetrics().stats(123);
    expect(read).toMatchObject({ steps: 0, atMs: 123, longestGapMs: 0, samples: 0 });
  });
});
