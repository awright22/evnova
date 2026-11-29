/**
 * Gamepad input.
 *
 * Spec section 13: every screen works by keyboard alone, and flight works by
 * gamepad too. A pad produces the same `FlightIntent` a keyboard does and the
 * same edge counts, so the frame loop merges the two and never knows which
 * hand the captain used.
 *
 * The standard mapping, as a browser reports it: the left stick turns, the
 * triggers burn and brake, the face buttons fire and act. Nothing here is
 * bindable yet — a pad's buttons are already named by the hardware, and
 * rebinding them is the smaller half of the problem.
 */

import type { Action } from '../shell/settings.ts';
import { EdgeCounts, type Edge } from './edges.ts';
import type { FlightIntent } from './input.ts';

/**
 * How far a stick must move before it counts.
 *
 * A worn stick rests a little off centre, and a hull that drifts to port
 * while nobody is touching it is a hull somebody will think is broken.
 */
const DEADZONE = 0.25;

/** A trigger is analogue; this is where it reads as pressed. */
const TRIGGER = 0.4;

/** The standard layout's button indices, named for what they do here. */
const BUTTON = {
  firePrimary: 0,
  fireSecondary: 1,
  land: 2,
  cycleTarget: 3,
  board: 4,
  chart: 8,
  jump: 9,
  brake: 6,
  thrust: 7,
} as const;

/**
 * What does each action on a pad, in the words on the hardware.
 *
 * The settings screen shows this rather than letting a captain rebind it:
 * a pad's buttons are already named by the thing in their hands, and the
 * standard layout is the layout every pad reports.
 */
export const PAD_CONTROLS: Record<Action, string> = {
  turnLeft: 'Left stick, to port',
  turnRight: 'Left stick, to starboard',
  thrust: 'Right trigger',
  brake: 'Left trigger',
  firePrimary: 'Bottom face button',
  fireSecondary: 'Right face button',
  cycleTarget: 'Top face button',
  land: 'Left face button',
  board: 'Left shoulder',
  chart: 'Select',
  jump: 'Start',
};

/** The name of the first connected pad, or nothing. */
export function connectedPad(): string | undefined {
  try {
    for (const pad of navigator.getGamepads()) {
      if (pad && pad.connected) return pad.id;
    }
  } catch {
    // No gamepad support in this context.
  }
  return undefined;
}

export class GamepadInput {
  /** Which edge buttons were down last sample, so a hold is not a stream. */
  private readonly wasDown = new Set<number>();

  /** Presses that act once, taken by the frame loop. */
  readonly edges = new EdgeCounts();

  /** The first pad the browser is reporting, or nothing. */
  private pad(): Gamepad | undefined {
    try {
      for (const pad of navigator.getGamepads()) {
        if (pad && pad.connected) return pad;
      }
    } catch {
      // No gamepad support in this context.
    }
    return undefined;
  }

  /**
   * Sample the pad, or nothing when there is none.
   *
   * Returns `undefined` rather than a resting intent so the caller can tell
   * "no pad" from "a pad being held still", and leave the keyboard alone.
   */
  sample(): FlightIntent | undefined {
    const pad = this.pad();
    if (!pad) return undefined;

    const down = (index: number): boolean => {
      const button = pad.buttons[index];
      if (!button) return false;
      return button.pressed || button.value > TRIGGER;
    };

    // Edges, counted once per press.
    const edge = (which: Edge): void => {
      const index = BUTTON[which];
      if (down(index)) {
        if (!this.wasDown.has(index)) {
          this.wasDown.add(index);
          this.edges.bump(which);
        }
      } else {
        this.wasDown.delete(index);
      }
    };

    edge('cycleTarget');
    edge('land');
    edge('board');
    edge('chart');
    edge('jump');

    const stick = pad.axes[0] ?? 0;
    const turn: -1 | 0 | 1 =
      stick < -DEADZONE ? -1 : stick > DEADZONE ? 1 : 0;

    return {
      turn,
      thrust: down(BUTTON.thrust) ? 1 : 0,
      brake: down(BUTTON.brake),
      firePrimary: down(BUTTON.firePrimary),
      fireSecondary: down(BUTTON.fireSecondary),
    };
  }
}

/**
 * Every hand at once.
 *
 * Whichever is asking for something wins: a captain with a thumb on the
 * stick and a finger on the arrow key is one captain, and the hull should
 * do what either of them says rather than what the last frame decided. The
 * keyboard is always there; a pad or the on-screen helm that is not in use
 * is passed as nothing and changes nothing.
 */
export function mergeIntents(
  keyboard: FlightIntent,
  ...others: readonly (FlightIntent | undefined)[]
): FlightIntent {
  let merged = keyboard;
  for (const other of others) {
    if (!other) continue;
    merged = {
      turn: merged.turn !== 0 ? merged.turn : other.turn,
      thrust: merged.thrust === 1 || other.thrust === 1 ? 1 : 0,
      brake: merged.brake || other.brake,
      firePrimary: merged.firePrimary || other.firePrimary,
      fireSecondary: merged.fireSecondary || other.fireSecondary,
    };
  }
  return merged;
}
