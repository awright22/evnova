import { describe, expect, it } from 'vitest';

import { Court } from './Court.ts';

/** A clock a test moves by hand. */
function clock(): { now: () => number; pass: (ms: number) => void } {
  let at = 1_000_000;
  return {
    now: () => at,
    pass: (ms) => {
      at += ms;
    },
  };
}

describe('the time the Prize Court allows on a seizure', () => {
  it('allows nobody anything until it is asked to', () => {
    const court = new Court(clock().now);
    expect(court.left('a')).toBe(0);
  });

  it('runs down, and is gone when it has run out', () => {
    const time = clock();
    const court = new Court(time.now);

    expect(court.allow('a', 120)).toBe(120_000);
    time.pass(45_000);
    expect(court.left('a')).toBe(75_000);
    time.pass(75_000);
    expect(court.left('a')).toBe(0);
    // And stays gone, rather than going negative and then being read as time.
    time.pass(10_000);
    expect(court.left('a')).toBe(0);
  });

  it('does not extend an allowance that is already running', () => {
    const time = clock();
    const court = new Court(time.now);

    court.allow('a', 120);
    time.pass(100_000);
    // A second seizure is more owed against the same deadline: a captain
    // cannot keep the Court waiting by being caught again.
    expect(court.allow('a', 120)).toBe(20_000);
    time.pass(20_000);
    expect(court.left('a')).toBe(0);
  });

  it('starts afresh once the last one has run out', () => {
    const time = clock();
    const court = new Court(time.now);

    court.allow('a', 60);
    time.pass(61_000);
    expect(court.allow('a', 60)).toBe(60_000);
  });

  it('keeps each captain their own time', () => {
    const time = clock();
    const court = new Court(time.now);

    court.allow('a', 120);
    time.pass(30_000);
    court.allow('b', 120);

    expect(court.left('a')).toBe(90_000);
    expect(court.left('b')).toBe(120_000);
  });

  it('closes when the composition is settled', () => {
    const time = clock();
    const court = new Court(time.now);

    court.allow('a', 120);
    court.close('a');
    expect(court.left('a')).toBe(0);
    // Closing what was never open is not an error: every settlement closes.
    court.close('nobody');
  });

  it('allows nothing when the tuning allows nothing', () => {
    const court = new Court(clock().now);
    expect(court.allow('a', 0)).toBe(0);
    expect(court.left('a')).toBe(0);
  });
});
