import { describe, expect, it } from 'vitest';

import { ACTIONS } from '../shell/settings.ts';
import { PAD_CONTROLS, mergeIntents } from './gamepad.ts';
import type { FlightIntent } from './input.ts';

const REST: FlightIntent = {
  turn: 0,
  thrust: 0,
  brake: false,
  firePrimary: false,
  fireSecondary: false,
};

describe('the pad layout', () => {
  it('names a control for every action a captain can be asked to press', () => {
    for (const action of ACTIONS) {
      expect(PAD_CONTROLS[action], action).toBeTruthy();
    }
  });
});

describe('merging the two hands', () => {
  it('leaves the keyboard alone when no pad is connected', () => {
    const keys: FlightIntent = { ...REST, turn: -1, thrust: 1 };
    expect(mergeIntents(keys, undefined)).toBe(keys);
  });

  it('takes the pad when the keys are idle', () => {
    const pad: FlightIntent = { ...REST, turn: 1, thrust: 1, firePrimary: true };
    expect(mergeIntents(REST, pad)).toEqual(pad);
  });

  it('lets the keys win the turn when both are pushing', () => {
    const keys: FlightIntent = { ...REST, turn: -1 };
    const pad: FlightIntent = { ...REST, turn: 1 };
    expect(mergeIntents(keys, pad).turn).toBe(-1);
  });

  it('takes a burn or a shot from whichever hand asked', () => {
    const keys: FlightIntent = { ...REST, firePrimary: true };
    const pad: FlightIntent = { ...REST, thrust: 1, brake: true, fireSecondary: true };
    const merged = mergeIntents(keys, pad);
    expect(merged.thrust).toBe(1);
    expect(merged.brake).toBe(true);
    expect(merged.firePrimary).toBe(true);
    expect(merged.fireSecondary).toBe(true);
  });

  it('keeps thrust an integer the simulation can step with', () => {
    const merged = mergeIntents({ ...REST, thrust: 1 }, { ...REST, thrust: 1 });
    expect(merged.thrust).toBe(1);
  });

  it('takes a third hand the same way, and skips one that is not there', () => {
    const touch: FlightIntent = { ...REST, turn: 1, brake: true };
    expect(mergeIntents(REST, undefined, touch)).toEqual(touch);
    // The pad has the turn; the stick's is not added to it or put over it.
    const pad: FlightIntent = { ...REST, turn: -1 };
    expect(mergeIntents(REST, pad, touch)).toEqual({ ...REST, turn: -1, brake: true });
  });
});
