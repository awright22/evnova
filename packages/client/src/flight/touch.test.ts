import { describe, expect, it } from 'vitest';

import {
  SPIKE_PROFILE,
  createFlightBody,
  shortestArc,
  speedOf,
  stepFlight,
  stepTiming,
  type FlightBody,
} from '@marque/shared';

import { ACTIONS } from '../shell/settings.ts';
import {
  STICK_BURN_FROM,
  STICK_BURN_UNTIL,
  STICK_BURN_WITHIN,
  STICK_DEADZONE,
  STICK_HOLD_WITHIN,
  STICK_TAKE_BACK,
  TOUCH_CONTROLS,
  TOUCH_LABELS,
  TouchInput,
  stickDrawnAt,
  stickIntent,
  stickUnder,
} from './touch.ts';

const profile = SPIKE_PROFILE;
// The game's own step: one sample of the stick to one fixed step of the hull.
const timing = stepTiming();

/** Fly a hull by a stick held one way for a while, the way the frame loop would. */
function fly(input: TouchInput, body: FlightBody, seconds: number): void {
  const steps = Math.round(seconds / timing.dt);
  for (let i = 0; i < steps; i++) {
    stepFlight(body, input.sample(body, profile), profile, timing);
  }
}

describe('the stick', () => {
  it('asks for nothing while it is at rest or barely moved', () => {
    const body = createFlightBody();
    expect(stickIntent(undefined, body, profile, false)).toEqual({ turn: 0, thrust: 0, burning: false });
    expect(stickIntent({ angle: 1, reach: STICK_DEADZONE - 0.01 }, body, profile, true)).toEqual({
      turn: 0,
      thrust: 0,
      burning: false,
    });
  });

  it('turns the short way toward where it points', () => {
    const body = createFlightBody(0, 0, 0);
    // South on the glass is a quarter turn to starboard of east.
    expect(stickIntent({ angle: Math.PI / 2, reach: 0.4 }, body, profile, false).turn).toBe(1);
    expect(stickIntent({ angle: -Math.PI / 2, reach: 0.4 }, body, profile, false).turn).toBe(-1);
  });

  it('only turns inside the burn line, and burns past it once the bow is round', () => {
    const body = createFlightBody(0, 0, 0);
    const inside = stickIntent({ angle: 0, reach: STICK_BURN_FROM - 0.02 }, body, profile, false);
    expect(inside.thrust).toBe(0);

    const out = stickIntent({ angle: 0, reach: STICK_BURN_FROM + 0.02 }, body, profile, false);
    expect(out.thrust).toBe(1);

    // Asked for, and withheld: the bow is a quarter turn off the heading.
    const across = stickIntent({ angle: Math.PI / 2, reach: 1 }, body, profile, false);
    expect(across.burning).toBe(true);
    expect(across.thrust).toBe(0);
    expect(Math.PI / 2).toBeGreaterThan(STICK_BURN_WITHIN);
  });

  it('holds a burn through a thumb that sags back across the line', () => {
    const body = createFlightBody(0, 0, 0);
    const between = (STICK_BURN_FROM + STICK_BURN_UNTIL) / 2;
    expect(stickIntent({ angle: 0, reach: between }, body, profile, false).thrust).toBe(0);
    expect(stickIntent({ angle: 0, reach: between }, body, profile, true).thrust).toBe(1);
    expect(stickIntent({ angle: 0, reach: STICK_BURN_UNTIL - 0.02 }, body, profile, true).thrust).toBe(0);
  });

  it('asks for no turn once she lies along it, so she does not hunt after a thumb', () => {
    const body = createFlightBody(0, 0, 0.3);
    const noise = STICK_HOLD_WITHIN * 0.6;
    expect(stickIntent({ angle: 0.3 + noise, reach: 0.5 }, body, profile, false).turn).toBe(0);
    expect(stickIntent({ angle: 0.3 - noise, reach: 0.5 }, body, profile, false).turn).toBe(0);
  });
});

describe('where the stick stands under a thumb', () => {
  const TRAVEL = 50;

  it('says nothing for a thumb that has landed and not moved, wherever it landed', () => {
    // The corner of the glass, where a thumb rests. The stick used to be
    // centred fifty pixels in from here, and read this as a hard push.
    for (const landed of [
      { x: 3, y: 216 },
      { x: 0, y: 0 },
      { x: 154, y: 110 },
    ]) {
      const under = stickUnder(landed, landed, TRAVEL);
      expect(under.state.reach).toBe(0);
      expect(under.centre).toEqual(landed);
      expect(under.offset).toEqual({ x: 0, y: 0 });
      // And so asks nothing of the hull.
      const body = createFlightBody(0, 0, 1);
      expect(stickIntent(under.state, body, profile, false)).toEqual({
        turn: 0,
        thrust: 0,
        burning: false,
      });
    }
  });

  it('measures the push from where the thumb landed', () => {
    const under = stickUnder({ x: 10, y: 200 }, { x: 35, y: 200 }, TRAVEL);
    expect(under.state.reach).toBeCloseTo(0.5, 6);
    expect(under.state.angle).toBeCloseTo(0, 6);
    expect(under.centre).toEqual({ x: 10, y: 200 });
  });

  it('brings the centre along behind a thumb that has gone past the rim', () => {
    const under = stickUnder({ x: 100, y: 100 }, { x: 100, y: 20 }, TRAVEL);
    expect(under.state.reach).toBe(1);
    // Thirty pixels past the rim, so the centre has come thirty pixels up.
    expect(under.centre.x).toBeCloseTo(100, 6);
    expect(under.centre.y).toBeCloseTo(70, 6);
    expect(under.offset.y).toBeCloseTo(-TRAVEL, 6);
    // Reversing from there takes one stroke: half way back is already a pull the other way.
    const back = stickUnder(under.centre, { x: 100, y: 95 }, TRAVEL);
    expect(back.state.angle).toBeCloseTo(Math.PI / 2, 6);
    expect(back.state.reach).toBeCloseTo(0.5, 6);
  });

  it('is drawn with all of it on its part of the glass, and only drawn there', () => {
    // Landed three pixels from the left edge and four from the bottom.
    const drawn = stickDrawnAt({ x: 3, y: 216 }, 308, 220, TRAVEL);
    expect(drawn).toEqual({ x: TRAVEL, y: 220 - TRAVEL });
    // In the open it is drawn where it is.
    expect(stickDrawnAt({ x: 150, y: 110 }, 308, 220, TRAVEL)).toEqual({ x: 150, y: 110 });
    // A part of the glass too small for a whole stick still gets an answer.
    expect(stickDrawnAt({ x: 10, y: 10 }, 60, 60, TRAVEL)).toEqual({ x: TRAVEL, y: TRAVEL });
  });
});

describe('a stick held while a pilot is given the helm', () => {
  it('does not take the helm back by staying where it was', () => {
    const input = new TouchInput();
    const body = createFlightBody(0, 0, Math.PI);
    input.steer(0, 1);
    expect(input.steering).toBe(true);

    input.give();
    expect(input.steering).toBe(false);
    expect(input.sample(body, profile)).toMatchObject({ turn: 0, thrust: 0 });

    // A thumb drifts while it rests. Less than the swing that takes her back is nothing.
    input.steer(STICK_TAKE_BACK - 0.05, 0.9);
    expect(input.steering).toBe(false);
    expect(input.sample(body, profile)).toMatchObject({ turn: 0, thrust: 0 });
  });

  it('takes it back when it is swung to point somewhere else', () => {
    const input = new TouchInput();
    const body = createFlightBody(0, 0, 0);
    input.steer(0, 1);
    input.give();
    input.steer(STICK_TAKE_BACK + 0.05, 1);
    expect(input.steering).toBe(true);
    expect(input.sample(body, profile).turn).toBe(1);
  });

  it('takes it back when it is let go and pushed again', () => {
    const input = new TouchInput();
    input.steer(0, 1);
    input.give();
    input.centre();
    expect(input.steering).toBe(false);
    input.steer(0, 1);
    expect(input.steering).toBe(true);
  });

  it('takes it back when it is brought to the middle and pushed out the same way', () => {
    const input = new TouchInput();
    input.steer(0, 1);
    input.give();
    input.steer(0, STICK_DEADZONE / 2);
    expect(input.steering).toBe(false);
    input.steer(0, 1);
    expect(input.steering).toBe(true);
  });

  it('is the captain’s at the first push when it was at rest as the helm was given', () => {
    const input = new TouchInput();
    // No thumb on it at all.
    input.give();
    input.steer(1, 0.5);
    expect(input.steering).toBe(true);
    // And a thumb resting on its centre.
    const resting = new TouchInput();
    resting.steer(0, 0);
    resting.give();
    resting.steer(2, 0.5);
    expect(resting.steering).toBe(true);
  });
});

describe('a hull flown by the stick', () => {
  it('comes round to the heading and stays on it', () => {
    const input = new TouchInput();
    const body = createFlightBody(0, 0, 0);
    const heading = 2.4;

    input.steer(heading, 0.5);
    fly(input, body, 3);

    expect(Math.abs(shortestArc(body.angle, heading))).toBeLessThan(STICK_HOLD_WITHIN);
    expect(Math.abs(body.angVel)).toBeLessThan(0.05);
    // Turned where she lay: inside the burn line the engine is never lit.
    expect(speedOf(body)).toBe(0);
  });

  it('makes way along the heading when the stick is at its rim', () => {
    const input = new TouchInput();
    const body = createFlightBody(0, 0, 0);
    const heading = -Math.PI / 2;

    input.steer(heading, 1);
    fly(input, body, 4);

    expect(speedOf(body)).toBeGreaterThan(profile.topSpeed * 0.5);
    // North on the glass, and very little of it sideways.
    expect(body.vy).toBeLessThan(0);
    expect(Math.abs(body.vx)).toBeLessThan(Math.abs(body.vy) * 0.2);
  });

  it('coasts when the thumb comes off, as she does when a key comes up', () => {
    const input = new TouchInput();
    const body = createFlightBody(0, 0, 0);
    input.steer(0, 1);
    fly(input, body, 2);
    const way = speedOf(body);

    input.centre();
    expect(input.steering).toBe(false);
    fly(input, body, 1);
    expect(speedOf(body)).toBeCloseTo(way, 3);
  });

  it('says a hand is on the stick even when it is asking for nothing', () => {
    const input = new TouchInput();
    const body = createFlightBody(0, 0, 1);
    // Dead along the bow, inside the burn line.
    input.steer(1, 0.4);
    expect(input.sample(body, profile)).toMatchObject({ turn: 0, thrust: 0 });
    expect(input.steering).toBe(true);
  });
});

describe('the buttons', () => {
  it('reports a held button for as long as it is held', () => {
    const input = new TouchInput();
    const body = createFlightBody();
    input.hold('brake', true);
    input.hold('firePrimary', true);
    expect(input.sample(body, profile)).toMatchObject({ brake: true, firePrimary: true, fireSecondary: false });
    input.hold('brake', false);
    expect(input.sample(body, profile)).toMatchObject({ brake: false, firePrimary: true });
  });

  it('counts a press once', () => {
    const input = new TouchInput();
    input.tap('land');
    expect(input.edges.take('land')).toBe(1);
    expect(input.edges.take('land')).toBe(0);
  });

  it('lets go of everything when the glass is covered', () => {
    const input = new TouchInput();
    const body = createFlightBody();
    input.steer(0, 1);
    input.hold('firePrimary', true);
    input.releaseAll();
    expect(input.steering).toBe(false);
    expect(input.sample(body, profile)).toEqual({
      turn: 0,
      thrust: 0,
      brake: false,
      firePrimary: false,
      fireSecondary: false,
    });
  });

  it('says so when everything is let go, until it is asked not to', () => {
    const input = new TouchInput();
    let told = 0;
    const stop = input.onRelease(() => {
      told += 1;
    });
    input.steer(0, 1);
    input.give();
    input.releaseAll();
    expect(told).toBe(1);
    // And nothing given away is remembered across it.
    input.steer(0, 1);
    expect(input.steering).toBe(true);

    stop();
    input.releaseAll();
    expect(told).toBe(1);
  });

  it('has a word for every button and a line for every action', () => {
    for (const label of Object.values(TOUCH_LABELS)) expect(label).toMatch(/^[A-Z][a-z]+$/);
    for (const action of ACTIONS) expect(TOUCH_CONTROLS[action], action).toBeTruthy();
  });
});
