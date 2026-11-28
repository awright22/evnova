import { describe, expect, it } from 'vitest';

import { content } from '../content/load.ts';
import { LANDING_RANGE, LANDING_SPEED } from '../net/protocol.ts';
import { placeAll } from '../ships/geometry.ts';
import { stepFlight, type FlightBody } from './flight.ts';
import { flyingProfile, profileTracker } from './combat.ts';
import { arriveAt } from './steering.ts';
import { stepTiming } from './timing.ts';

const { blueprints, modules, tuning } = content();
const timing = stepTiming();

/** Fly a hull in from a start with the helm, and say how it went. */
function flyIn(
  blueprintId: string,
  start: { x: number; y: number; angle: number; vx: number; vy: number },
  berthRadius: number,
): { seconds: number; arrived: boolean; closest: number; overshoots: number } {
  const blueprint = blueprints.get(blueprintId)!;
  const placed = placeAll(blueprint.placements, modules);
  const profile = flyingProfile(placed, placed.map((module) => module.def.hitPoints), tuning);
  const body: FlightBody = { ...start, angVel: 0 };
  const within = berthRadius + LANDING_RANGE * 0.6;
  const reach = berthRadius + LANDING_RANGE;

  let closest = Infinity;
  let overshoots = 0;
  let wasInside = false;
  for (let step = 0; step < 240 * 30; step += 1) {
    const helm = arriveAt(body, 0, 0, profile, within, LANDING_SPEED * 0.8);
    stepFlight(body, helm, profile, timing);
    const distance = Math.hypot(body.x, body.y);
    closest = Math.min(closest, distance);
    const inside = distance <= reach;
    if (wasInside && !inside) overshoots += 1;
    wasInside = inside;
    if (inside && Math.hypot(body.vx, body.vy) <= LANDING_SPEED) {
      return { seconds: (step + 1) * timing.dt, arrived: true, closest, overshoots };
    }
  }
  return { seconds: 240, arrived: false, closest, overshoots };
}

describe('arriveAt', () => {
  const hulls = [...blueprints.keys()];

  it('brings every catalogue hull into a berth\'s roads slow enough to be taken alongside', () => {
    for (const id of hulls) {
      for (const berthRadius of [75, 125]) {
        for (const from of [900, 4500, 12_000]) {
          // From rest, pointing the wrong way: the worst place to start.
          const out = flyIn(id, { x: from, y: 0, angle: 0, vx: 0, vy: 0 }, berthRadius);
          expect(out.arrived, `${id} from ${from} to a berth of ${berthRadius}`).toBe(true);
          // And without sailing through and coming back.
          expect(out.overshoots, `${id} from ${from} overshot`).toBe(0);
        }
      }
    }
  });

  it('does it from a full-speed pass across the berth, too', () => {
    for (const id of hulls) {
      const blueprint = blueprints.get(id)!;
      const placed = placeAll(blueprint.placements, modules);
      const profile = flyingProfile(placed, placed.map((module) => module.def.hitPoints), tuning);
      const out = flyIn(id, { x: -1500, y: 600, angle: 0, vx: profile.topSpeed, vy: 0 }, 100);
      expect(out.arrived, `${id} crossing at ${Math.round(profile.topSpeed)}`).toBe(true);
    }
  });

  it('takes a starter in from a lane\'s mouth in about the time flying it by hand does', () => {
    const out = flyIn('prudent-return', { x: tuning.world.arrivalStandoff, y: 0, angle: Math.PI, vx: 0, vy: 0 }, 100);
    expect(out.arrived).toBe(true);
    expect(out.seconds).toBeLessThan(40);
  });
});

describe('profileTracker', () => {
  it('weighs a hull by what is in its hold and its tanks', () => {
    const placed = placeAll(blueprints.get('fair-wear-and-tear')!.placements, modules);
    const hp = placed.map((module) => module.def.hitPoints);
    const tracked = profileTracker(placed, tuning);

    const light = tracked({ moduleHp: hp, laden: 0, fuel: 0 });
    const laden = tracked({ moduleHp: hp, laden: 120, fuel: 40 });

    // Spec section 7: a full hold flies worse than an empty one.
    expect(laden.mass).toBeGreaterThan(light.mass);
    expect(laden.thrustAccel).toBeLessThan(light.thrustAccel);
    expect(laden.topSpeed).toBeLessThan(light.topSpeed);
    expect(laden.maxTurnRate).toBeLessThanOrEqual(light.maxTurnRate);
    // And noticeably, for a hauler: a fifth or more off its acceleration.
    expect(laden.thrustAccel / light.thrustAccel).toBeLessThan(0.85);
  });

  it('leaves a starter with full tanks close to how it has always flown', () => {
    const placed = placeAll(blueprints.get('prudent-return')!.placements, modules);
    const hp = placed.map((module) => module.def.hitPoints);
    const tracked = profileTracker(placed, tuning);

    const bare = tracked({ moduleHp: hp, laden: 0, fuel: 0 });
    const fuelled = tracked({ moduleHp: hp, laden: 0, fuel: 30 });
    const full = tracked({ moduleHp: hp, laden: 20, fuel: 30 });

    expect(fuelled.topSpeed / bare.topSpeed).toBeGreaterThan(0.96);
    expect(full.topSpeed / bare.topSpeed).toBeGreaterThan(0.88);
    expect(full.topSpeed).toBeLessThan(fuelled.topSpeed);
  });

  it('derives again only when something it depends on has moved', () => {
    const placed = placeAll(blueprints.get('prudent-return')!.placements, modules);
    const hp = placed.map((module) => module.def.hitPoints);
    const tracked = profileTracker(placed, tuning);

    const first = tracked({ moduleHp: hp, laden: 5, fuel: 10 });
    expect(tracked({ moduleHp: [...hp], laden: 5, fuel: 10 })).toBe(first);
    expect(tracked({ moduleHp: hp, laden: 6, fuel: 10 })).not.toBe(first);
  });
});
