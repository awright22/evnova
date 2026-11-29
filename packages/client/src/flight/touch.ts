/**
 * Touch input.
 *
 * A phone has no keys and no pad, so the helm is drawn on the glass: a stick
 * under one thumb and a few buttons under the other (`hud/TouchHelm.tsx`).
 * This is what they write to. It produces the same `FlightIntent` a keyboard
 * does and the same edge counts, so the frame loop merges it with the other
 * two hands and never knows a thumb was involved.
 *
 * The stick is a heading and not a rudder. A key says "turn to port" for as
 * long as it is held, and the captain watches the bow and lets go. A thumb on
 * glass has nothing to feel for the centre with, so holding a stick a little
 * to one side for exactly long enough is not something it can do. Instead the
 * stick points where the bow should point, and the hull is brought round to
 * it by the same `turnToward` an NPC pilot steers with. Pushed out to the rim
 * it burns as well, once the bow has come onto the heading.
 *
 * Nothing here touches the page. The component reports what the thumbs are
 * doing; this turns it into intent, which is what makes it testable.
 */

import {
  isAimedAt,
  shortestArc,
  turnToward,
  type FlightBody,
  type ShipProfile,
} from '@marque/shared';

import type { Action } from '../shell/settings.ts';
import { EdgeCounts, type Edge } from './edges.ts';
import type { FlightIntent } from './input.ts';

/**
 * How far the stick must be pushed before it counts, as a share of its travel.
 *
 * A thumb that has only just landed is not yet pointing anywhere, and the
 * angle of a touch a few pixels off the centre is mostly noise.
 */
export const STICK_DEADZONE = 0.22;

/**
 * Past this the stick burns as well as turns.
 *
 * Inside it the hull only comes round, which is how a captain lays a fixed
 * gun on something without closing with it.
 */
export const STICK_BURN_FROM = 0.72;

/**
 * And the burn holds until the stick comes back inside this.
 *
 * Two figures and not one: a thumb resting on the line would otherwise light
 * and cut the engine on every other frame.
 */
export const STICK_BURN_UNTIL = 0.56;

/**
 * How nearly the bow must be on the stick's heading before the engine is lit,
 * in radians. Burning through the whole of a turn throws the hull sideways,
 * and flight here is inertial: what is thrown sideways stays thrown.
 */
export const STICK_BURN_WITHIN = 0.45;

/**
 * How close to the heading counts as on it, in radians, and how slow a spin
 * counts as none. Inside both the stick asks for no turn at all, and the
 * manoeuvring thrusters settle what is left. A touch reports its place to the
 * pixel, and a pixel at the rim of a stick is a degree or two, so without
 * this the hull would hunt after a thumb that thinks it is holding still.
 */
export const STICK_HOLD_WITHIN = 0.05;
export const STICK_HOLD_SPIN = 0.25;

/**
 * How far round the stick must be swung to take the helm back from a pilot
 * it was given to while the thumb was still on it, in radians. About a
 * third of a quarter turn: more than a thumb drifts while it is only
 * resting where it was, and much less than it moves to point somewhere new.
 */
export const STICK_TAKE_BACK = 0.6;

/** Where the stick is: which way it points on the glass, and how far it is pushed. */
export interface StickState {
  /**
   * Radians on the glass, which is the world's own angle: the camera never
   * turns, so east on the screen is east in the system.
   */
  readonly angle: number;
  /** 0 at rest to 1 at the rim. */
  readonly reach: number;
}

/** A place on the glass, in CSS pixels. */
export interface GlassPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Where the stick stands once the thumb is here, and what it then says.
 *
 * The centre is wherever the thumb first came down, to the pixel. A thumb
 * that has landed and not moved is pushing nowhere, whatever part of the
 * glass it landed on: the centre was once pulled in from the edges so that
 * the whole of the stick was drawn on the glass, and a thumb resting in the
 * corner, which is where a thumb rests, was read as a hard push toward it.
 * Where the stick is drawn is a separate question (`stickDrawnAt`).
 *
 * Past the rim the centre follows the thumb, so a thumb that has slid too
 * far is still on the stick and reversing it takes one stroke.
 */
export function stickUnder(
  centre: GlassPoint,
  thumb: GlassPoint,
  travel: number,
): { centre: GlassPoint; offset: GlassPoint; state: StickState } {
  let dx = thumb.x - centre.x;
  let dy = thumb.y - centre.y;
  const far = Math.hypot(dx, dy);
  let stands = centre;
  if (far > travel) {
    const over = far - travel;
    stands = { x: centre.x + (dx / far) * over, y: centre.y + (dy / far) * over };
    dx = (dx / far) * travel;
    dy = (dy / far) * travel;
  }
  return {
    centre: stands,
    offset: { x: dx, y: dy },
    // A thumb dead on the centre has no direction; east is as good as any,
    // and at no reach nothing reads it.
    state: { angle: far === 0 ? 0 : Math.atan2(dy, dx), reach: Math.min(1, far / travel) },
  };
}

/**
 * Where to draw a stick whose centre is here, so that all of it is on its
 * part of the glass. Only the drawing: what the stick says is measured from
 * the centre itself.
 */
export function stickDrawnAt(
  centre: GlassPoint,
  width: number,
  height: number,
  travel: number,
): GlassPoint {
  const inside = (value: number, span: number): number =>
    Math.min(Math.max(value, travel), Math.max(travel, span - travel));
  return { x: inside(centre.x, width), y: inside(centre.y, height) };
}

/** The buttons that act for as long as they are held. */
export type TouchHold = 'brake' | 'firePrimary' | 'fireSecondary';

/**
 * What each button reads on the glass.
 *
 * One word each, because the thumb pressing it covers the rest. The banner
 * that says what is in reach names a button by the same word, the way it
 * names a key for a captain with a keyboard.
 */
export const TOUCH_LABELS: Record<TouchHold | Edge, string> = {
  brake: 'Brake',
  firePrimary: 'Guns',
  fireSecondary: 'Racks',
  cycleTarget: 'Mark',
  land: 'Berth',
  board: 'Board',
  chart: 'Chart',
  jump: 'Spool',
};

/**
 * What does each action on the glass, for the settings screen.
 *
 * Shown and not bindable, as the pad's are: where a button stands is decided
 * by where a thumb can reach.
 */
export const TOUCH_CONTROLS: Record<Action, string> = {
  turnLeft: 'The stick, toward where she should point',
  turnRight: 'The stick, toward where she should point',
  thrust: 'The stick, out to its rim',
  brake: `${TOUCH_LABELS.brake}, held`,
  firePrimary: `${TOUCH_LABELS.firePrimary}, held`,
  fireSecondary: `${TOUCH_LABELS.fireSecondary}, held`,
  cycleTarget: TOUCH_LABELS.cycleTarget,
  land: TOUCH_LABELS.land,
  board: `${TOUCH_LABELS.board}, when something is adrift alongside`,
  chart: TOUCH_LABELS.chart,
  jump: `${TOUCH_LABELS.jump}, once a course is plotted`,
};

/**
 * What a stick held like this asks of a hull lying like that.
 *
 * Pure, so it can be tested without a page. `wasBurning` is the answer the
 * last frame got, for the two burn thresholds.
 */
export function stickIntent(
  stick: StickState | undefined,
  body: FlightBody,
  profile: ShipProfile,
  wasBurning: boolean,
): { turn: -1 | 0 | 1; thrust: 0 | 1; burning: boolean } {
  if (!stick || stick.reach < STICK_DEADZONE) return { turn: 0, thrust: 0, burning: false };

  const error = Math.abs(shortestArc(body.angle, stick.angle));
  const settled = error < STICK_HOLD_WITHIN && Math.abs(body.angVel) < STICK_HOLD_SPIN;
  const turn = settled ? 0 : turnToward(body, stick.angle, profile);

  // Asked for by where the thumb is, and given once the bow agrees.
  const burning = stick.reach >= (wasBurning ? STICK_BURN_UNTIL : STICK_BURN_FROM);
  const thrust = burning && isAimedAt(body, stick.angle, STICK_BURN_WITHIN) ? 1 : 0;

  return { turn, thrust, burning };
}

export class TouchInput {
  private stick: StickState | undefined;
  private burning = false;
  private readonly held = new Set<TouchHold>();
  /** The stick as it stood when the helm was given to a pilot, until it is moved. */
  private given: StickState | undefined;
  private readonly onReleased = new Set<() => void>();

  /** Presses that act once, taken by the frame loop. */
  readonly edges = new EdgeCounts();

  /** The thumb moved the stick. */
  steer(angle: number, reach: number): void {
    this.stick = { angle, reach: Math.min(1, Math.max(0, reach)) };
  }

  /** The thumb came off the stick. */
  centre(): void {
    this.stick = undefined;
    this.given = undefined;
  }

  /**
   * The captain has asked a pilot to take her, with the stick as it is.
   *
   * Any touch of the captain's own helm takes it back from a berth's pilot,
   * and a thumb pressing Berth usually has its partner still on the stick,
   * pushed toward the berth. That thumb has not asked for anything new. So
   * the stick as it stands is set aside, and it is the captain's again once
   * it is let go and pushed, or swung to point somewhere else.
   */
  give(): void {
    this.given = this.stick;
    this.burning = false;
  }

  /** The stick, when it is the captain's to steer by, and nothing when a pilot has it. */
  private inHand(): StickState | undefined {
    const stick = this.stick;
    const given = this.given;
    if (!stick || !given) return stick;
    // Brought back to the middle: the pilot keeps her, and the next push is the captain's.
    if (stick.reach < STICK_DEADZONE) {
      this.given = undefined;
      return stick;
    }
    const swung = Math.abs(shortestArc(given.angle, stick.angle)) >= STICK_TAKE_BACK;
    // Still pushed where it was when the helm was given away.
    if (given.reach >= STICK_DEADZONE && !swung) return undefined;
    this.given = undefined;
    return stick;
  }

  /** A held button went down or came up. */
  hold(action: TouchHold, down: boolean): void {
    if (down) this.held.add(action);
    else this.held.delete(action);
  }

  /** A button that acts once was pressed. */
  tap(action: Edge): void {
    this.edges.bump(action);
  }

  /**
   * Let go of everything held.
   *
   * Called when something is put over the glass: a thumb that was down when
   * the chart opened may come up over the chart, where nothing is listening
   * for it, and the hull would burn on under it.
   */
  releaseAll(): void {
    this.stick = undefined;
    this.given = undefined;
    this.burning = false;
    this.held.clear();
    for (const told of this.onReleased) told();
  }

  /**
   * Be told when everything is let go at once. Returns the function that stops it.
   *
   * For what draws the helm: a thumb whose lifting the browser never
   * reported would otherwise leave its control drawn as held.
   */
  onRelease(told: () => void): () => void {
    this.onReleased.add(told);
    return () => this.onReleased.delete(told);
  }

  /**
   * Whether the captain's own hand is on the stick.
   *
   * Asked by the frame loop, which hands the helm back from a berth's pilot
   * the moment the captain steers. The intent alone does not say: a stick
   * held dead along the bow asks for no turn and no burn, and is still a
   * hand on the helm.
   */
  get steering(): boolean {
    const stick = this.inHand();
    return stick !== undefined && stick.reach >= STICK_DEADZONE;
  }

  /**
   * Sample the current intent. Called once per frame, with the hull the
   * prediction has now and the profile it flies by.
   */
  sample(body: FlightBody, profile: ShipProfile): FlightIntent {
    const helm = stickIntent(this.inHand(), body, profile, this.burning);
    this.burning = helm.burning;
    return {
      turn: helm.turn,
      thrust: helm.thrust,
      brake: this.held.has('brake'),
      firePrimary: this.held.has('firePrimary'),
      fireSecondary: this.held.has('fireSecondary'),
    };
  }
}
