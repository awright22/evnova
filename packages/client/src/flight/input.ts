/**
 * Keyboard input.
 *
 * Reads the physical key so the controls work on any layout, and holds a
 * simple pressed-set rather than edge events: flight input is sampled once per
 * fixed step, not driven by the browser's key-repeat.
 *
 * Bindings become rebindable in M9; the defaults here are the ones the spec
 * names.
 */

import { DEFAULT_BINDINGS, type Action, type Binding } from '../shell/settings.ts';
import { EDGES, EdgeCounts, type Edge } from './edges.ts';

export interface FlightIntent {
  /** -1 left, 0 hold, 1 right. */
  readonly turn: -1 | 0 | 1;
  /** 1 to burn the main engine. */
  readonly thrust: 0 | 1;
  /** Turn retrograde and burn to a stop. */
  readonly brake: boolean;
  /** Fire fixed guns and turrets. */
  readonly firePrimary: boolean;
  /** Fire missile racks. */
  readonly fireSecondary: boolean;
}

/**
 * What each action is bound to, from the captain's settings.
 *
 * Held actions read a set; the edges read a pair. Taken as a whole rather
 * than key by key so that rebinding is one swap, and so a captain who has
 * never opened the settings gets exactly what they always got.
 */
function keysFor(bindings: Record<Action, Binding>): {
  held: Record<'turnLeft' | 'turnRight' | 'thrust' | 'brake' | 'firePrimary' | 'fireSecondary', Set<string>>;
  edges: Record<Edge, Set<string>>;
  consumed: Set<string>;
} {
  const set = (action: Action): Set<string> =>
    new Set(bindings[action].filter((code) => code !== ''));

  const held = {
    turnLeft: set('turnLeft'),
    turnRight: set('turnRight'),
    thrust: set('thrust'),
    brake: set('brake'),
    firePrimary: set('firePrimary'),
    fireSecondary: set('fireSecondary'),
  };
  const edges = {
    cycleTarget: set('cycleTarget'),
    land: set('land'),
    board: set('board'),
    chart: set('chart'),
    jump: set('jump'),
  };

  // Keys the game consumes, so the page does not also scroll or tab away.
  const consumed = new Set<string>();
  for (const codes of [...Object.values(held), ...Object.values(edges)]) {
    for (const code of codes) consumed.add(code);
  }

  return { held, edges, consumed };
}

export class KeyboardInput {
  private readonly pressed = new Set<string>();
  private keys: ReturnType<typeof keysFor>;
  /** Presses that act once, taken by the frame loop. */
  readonly edges = new EdgeCounts();
  private readonly onKeyDown: (event: KeyboardEvent) => void;
  private readonly onKeyUp: (event: KeyboardEvent) => void;
  private readonly onBlur: () => void;

  constructor(
    target: Window = window,
    bindings: Record<Action, Binding> = DEFAULT_BINDINGS,
  ) {
    this.keys = keysFor(bindings);

    this.onKeyDown = (event) => {
      // Never swallow a key while the captain is typing somewhere.
      if (isTextEntry(event.target)) return;
      if (this.keys.consumed.has(event.code)) event.preventDefault();
      // One press, one count: holding Tab should not spin through every
      // hull in the system, so the browser's key-repeat is not a press.
      if (!event.repeat) {
        for (const edge of EDGES) {
          if (this.keys.edges[edge].has(event.code)) this.edges.bump(edge);
        }
      }
      this.pressed.add(event.code);
    };
    this.onKeyUp = (event) => {
      this.pressed.delete(event.code);
    };
    // Losing focus with a key held would leave the ship burning forever.
    this.onBlur = () => this.pressed.clear();

    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
    this.target = target;
  }

  private readonly target: Window;

  /**
   * Drop every held key.
   *
   * Called when something else takes the keyboard, such as the chat composer
   * opening: a key held at that moment has no keyup to clear it while the
   * captain types, and the ship would burn through the whole conversation.
   */
  releaseAll(): void {
    this.pressed.clear();
  }

  /** Sample the current intent. Called once per fixed step. */
  sample(): FlightIntent {
    const { held } = this.keys;
    const left = anyPressed(this.pressed, held.turnLeft);
    const right = anyPressed(this.pressed, held.turnRight);
    // Both keys held cancel out, rather than the later one winning.
    const turn: -1 | 0 | 1 = left === right ? 0 : left ? -1 : 1;

    return {
      turn,
      thrust: anyPressed(this.pressed, held.thrust) ? 1 : 0,
      brake: anyPressed(this.pressed, held.brake),
      firePrimary: anyPressed(this.pressed, held.firePrimary),
      fireSecondary: anyPressed(this.pressed, held.fireSecondary),
    };
  }

  /** Take new bindings without rebuilding the view they are flying in. */
  rebind(bindings: Record<Action, Binding>): void {
    this.keys = keysFor(bindings);
    this.pressed.clear();
  }

  destroy(): void {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
    this.pressed.clear();
  }
}

function anyPressed(pressed: ReadonlySet<string>, keys: ReadonlySet<string>): boolean {
  for (const key of keys) if (pressed.has(key)) return true;
  return false;
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}
