/**
 * Where a hull comes out of a lane.
 *
 * Short of the system's principal berth, on the heading it jumped on: the
 * hull keeps pointing where it was pointing, and the berth is ahead of it.
 *
 * It used to come out at 0.82 of the system's radius from the star, which is
 * twenty-odd thousand units from anything, and a starter covers two hundred
 * a second: every jump ended in a minute and a half to nearly three minutes
 * of holding one key down in an empty sky, which was three quarters of a
 * trade run. The standoff is set just outside the ring the Unlettered hold
 * round a berth, so in the Marque a captain still comes out with them between
 * the hull and the berth and has the choice to make; it is the flying to get
 * to that choice that is gone.
 */

import type { SystemDef, Tuning } from '../content/schema.ts';

export interface Arrival {
  readonly x: number;
  readonly y: number;
  /** The heading the hull arrives on, radians: the one it jumped on. */
  readonly angle: number;
}

export function arrivalPoint(
  system: Pick<SystemDef, 'ports'>,
  heading: number,
  tuning: Pick<Tuning, 'world'>,
): Arrival {
  const { arrivalStandoff, arrivalStarClearance } = tuning.world;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);

  // The principal berth is the one traffic keeps: where freighters lie off
  // and patrols stand. A system with no berth has only its star to arrive at.
  const berth = system.ports[0];
  let x = (berth?.x ?? 0) - cos * arrivalStandoff;
  let y = (berth?.y ?? 0) - sin * arrivalStandoff;

  // Not in the star. A heading that runs from the star to the berth would
  // put the hull on top of it; it is set down that far out on the same side.
  const fromStar = Math.hypot(x, y);
  if (fromStar < arrivalStarClearance) {
    const outX = fromStar > 1e-6 ? x / fromStar : -cos;
    const outY = fromStar > 1e-6 ? y / fromStar : -sin;
    x = outX * arrivalStarClearance;
    y = outY * arrivalStarClearance;
  }

  return { x, y, angle: heading };
}
