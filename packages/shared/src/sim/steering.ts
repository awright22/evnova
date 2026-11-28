/**
 * Steering helpers shared by NPC pilots and headless bots.
 *
 * These produce the same `FlightCommand` a human would hold on the keyboard,
 * so an NPC flies through exactly the same physics step as a player. They are
 * pure functions of the body, the target and the profile, which keeps NPC
 * behaviour deterministic inside the fixed-step loop.
 */

import { shortestArc, sign } from '../math/scalar.ts';
import type { FlightBody } from './flight.ts';
import type { ShipProfile } from './profile.ts';

/** Angular error below which the ship is considered on target. */
const AIM_DEADZONE = 0.02;

/**
 * Pick a turn input that rotates toward `targetAngle` without overshooting.
 *
 * Looks ahead at the rotation the ship would sweep while arresting its current
 * angular velocity. If that sweep would carry it past the target, it
 * counter-turns instead, which is what a pilot feathering the thrusters does.
 */
export function turnToward(
  body: FlightBody,
  targetAngle: number,
  profile: ShipProfile,
): -1 | 0 | 1 {
  const error = shortestArc(body.angle, targetAngle);
  if (Math.abs(error) < AIM_DEADZONE && Math.abs(body.angVel) < AIM_DEADZONE) return 0;

  // Rotation still to come if we started arresting the spin right now.
  const stoppingSweep = (body.angVel * body.angVel) / (2 * profile.turnAccel);

  if (body.angVel !== 0 && sign(body.angVel) === sign(error) && stoppingSweep >= Math.abs(error)) {
    // Already going to arrive or overshoot: kill the rotation.
    return -sign(body.angVel) as -1 | 1;
  }
  return sign(error);
}

/** True when the ship is pointed close enough to `targetAngle` to burn. */
export function isAimedAt(body: FlightBody, targetAngle: number, tolerance = 0.3): boolean {
  return Math.abs(shortestArc(body.angle, targetAngle)) <= tolerance;
}

/** Bearing from the ship to a point, in radians. */
export function bearingTo(body: FlightBody, x: number, y: number): number {
  return Math.atan2(y - body.y, x - body.x);
}

/** Straight-line distance from the ship to a point. */
export function distanceTo(body: FlightBody, x: number, y: number): number {
  return Math.hypot(x - body.x, y - body.y);
}

/**
 * Fly to a point and stop there.
 *
 * Aims at the target, burns while roughly aligned, and brakes once inside the
 * distance it needs to shed its current speed. The arrival radius falls out of
 * the ship's own acceleration, so a heavy freighter starts braking earlier than
 * a shuttle without any per-ship tuning.
 */
export function seekPoint(
  body: FlightBody,
  x: number,
  y: number,
  profile: ShipProfile,
  arriveWithin = 40,
): { turn: -1 | 0 | 1; thrust: 0 | 1; brake: boolean } {
  const distance = distanceTo(body, x, y);
  const speed = Math.hypot(body.vx, body.vy);

  // Distance needed to come to rest at full thrust, plus a margin for the
  // turn-around. Braking early reads as competent piloting; braking late
  // reads as a bug.
  const stoppingDistance = (speed * speed) / (2 * profile.thrustAccel) + speed * 0.35;

  if (distance <= arriveWithin) {
    return { turn: 0, thrust: 0, brake: speed > 0 };
  }
  if (stoppingDistance >= distance) {
    return { turn: 0, thrust: 0, brake: true };
  }

  const bearing = bearingTo(body, x, y);
  return {
    turn: turnToward(body, bearing, profile),
    thrust: isAimedAt(body, bearing) ? 1 : 0,
    brake: false,
  };
}

/**
 * Fly to a ring round a point and be slow when inside it.
 *
 * The helm a berth's pilot would keep: make for the world, come about in
 * time, and be under `arriveSpeed` inside `arriveWithin` of it.
 *
 * It steers by velocity and not by position. At every distance there is a
 * speed toward the berth worth having — the most that can still be shed in
 * the room that is left, after the time the hull takes to come right about —
 * and the helm burns along whatever separates the hull's velocity from that.
 * So it kills a drift across the berth as readily as it brakes into it, and a
 * hauler that takes four seconds to turn through half a circle starts turning
 * eight hundred units sooner than a hull that takes one. `seekPoint` reckons
 * without the turn, which is fine for arriving somewhere near a point and
 * sails a heavy hull straight through a ring a hundred units deep.
 */
export function arriveAt(
  body: FlightBody,
  x: number,
  y: number,
  profile: ShipProfile,
  arriveWithin: number,
  arriveSpeed: number,
): { turn: -1 | 0 | 1; thrust: 0 | 1; brake: boolean } {
  const dx = x - body.x;
  const dy = y - body.y;
  const distance = Math.hypot(dx, dy);
  const outside = distance - arriveWithin;
  const speed = Math.hypot(body.vx, body.vy);

  // Inside the ring: nothing to do but be slow enough.
  if (outside <= 0 || distance < 1e-6) {
    return { turn: 0, thrust: 0, brake: speed > arriveSpeed * 0.8 };
  }

  const ux = dx / distance;
  const uy = dy / distance;

  // Coming right about: the sweep, and getting the spin up and off again.
  const turnRate = Math.max(0.15, profile.maxTurnRate);
  const about = Math.PI / turnRate + turnRate / Math.max(0.05, profile.turnAccel);
  // Not the whole of the engine: the hull is never quite square to the burn.
  const burn = profile.thrustAccel * 0.85;
  // The most speed that can still be shed: v * about + (v^2 - slow^2) / 2a = room.
  const most =
    -burn * about
    + Math.sqrt(burn * burn * about * about + 2 * burn * outside + arriveSpeed * arriveSpeed);
  const wanted = Math.min(profile.topSpeed * 0.98, Math.max(arriveSpeed * 0.9, most));

  // What the velocity ought to be, and what separates the hull's from it.
  const ex = ux * wanted - body.vx;
  const ey = uy * wanted - body.vy;
  const slack = Math.max(6, profile.topSpeed * 0.04);
  if (Math.hypot(ex, ey) <= slack) {
    // On the curve: coast, with the bow on the berth.
    return { turn: turnToward(body, Math.atan2(uy, ux), profile), thrust: 0, brake: false };
  }

  const aim = Math.atan2(ey, ex);
  return {
    turn: turnToward(body, aim, profile),
    thrust: isAimedAt(body, aim) ? 1 : 0,
    brake: false,
  };
}
