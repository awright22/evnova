import { describe, expect, it } from 'vitest';

import { content } from '../content/load.ts';
import { LANDING_RANGE } from '../net/protocol.ts';
import { arrivalPoint } from './arrival.ts';

const { systems, tuning } = content();

describe('arrivalPoint', () => {
  it('keeps the heading the hull jumped on', () => {
    for (const system of systems.values()) {
      for (const heading of [0, 1.1, -2.4, Math.PI]) {
        expect(arrivalPoint(system, heading, tuning).angle).toBe(heading);
      }
    }
  });

  it('comes out short of the principal berth with the berth ahead', () => {
    for (const system of systems.values()) {
      const berth = system.ports[0]!;
      for (let i = 0; i < 16; i++) {
        const heading = (i / 16) * Math.PI * 2 - Math.PI;
        const at = arrivalPoint(system, heading, tuning);
        const distance = Math.hypot(berth.x - at.x, berth.y - at.y);
        // Never closer than the standoff: the push out of the star only
        // ever moves a hull away from a berth that lies beyond the star.
        expect(distance, `${system.id} at ${heading}`).toBeLessThanOrEqual(
          tuning.world.arrivalStandoff + tuning.world.arrivalStarClearance,
        );
        expect(distance).toBeGreaterThan(berth.radius + LANDING_RANGE);
        // Unless it was moved out of the star, the berth is dead ahead.
        if (Math.hypot(at.x, at.y) > tuning.world.arrivalStarClearance + 1) {
          const bearing = Math.atan2(berth.y - at.y, berth.x - at.x);
          const off = Math.atan2(Math.sin(bearing - heading), Math.cos(bearing - heading));
          expect(Math.abs(off)).toBeLessThan(1e-6);
          expect(distance).toBeCloseTo(tuning.world.arrivalStandoff, 6);
        }
      }
    }
  });

  it('never comes out in the star', () => {
    for (const system of systems.values()) {
      const berth = system.ports[0]!;
      // The worst heading: straight from the star out to the berth.
      const heading = Math.atan2(berth.y, berth.x);
      const at = arrivalPoint(system, heading, tuning);
      expect(Math.hypot(at.x, at.y)).toBeGreaterThanOrEqual(tuning.world.arrivalStarClearance - 1e-6);
      expect(Math.hypot(at.x, at.y)).toBeGreaterThan(system.star.radius * 4);
    }
  });

  it('comes out beyond the ring the Unlettered hold round a berth', () => {
    // They scatter up to raiderScatter about an anchor raiderStandoff out.
    expect(tuning.world.arrivalStandoff).toBeGreaterThan(
      tuning.world.raiderStandoff + tuning.world.raiderScatter,
    );
  });

  it('arrives at the star itself only in a system with no berth', () => {
    const at = arrivalPoint({ ports: [] }, 0.5, tuning);
    expect(Math.hypot(at.x, at.y)).toBeCloseTo(tuning.world.arrivalStandoff, 6);
  });
});
