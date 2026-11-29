/**
 * The helm, on the glass.
 *
 * What a phone has in place of a keyboard: a stick under the left thumb, the
 * guns and the brake under the right, and the things a captain asks for once
 * (a berth, the chart, the lane) along the bottom edge between them. Each
 * writes to a `TouchInput`, which the frame loop reads beside the keyboard
 * and the pad.
 *
 * Laid out for thumbs, which is the only reason anything here is where it
 * is. The corners a thumb reaches without the hand moving hold what is used
 * while flying, the buttons under them are larger than any other control in
 * the game, and the instruments those corners used to hold move to the top
 * edge (`hud.css`). The stick has no fixed place: it comes up under the
 * thumb wherever the thumb lands in its part of the glass, so nobody has to
 * look down to find it.
 *
 * Only controls the hull can use are drawn. A draught without racks has no
 * Racks button, and Spool is there once a course is plotted.
 */

import { useEffect, useRef, useState } from 'react';

import type { Edge } from '../flight/edges.ts';
import {
  STICK_BURN_FROM,
  STICK_BURN_UNTIL,
  STICK_DEADZONE,
  TOUCH_LABELS,
  stickDrawnAt,
  stickUnder,
  type TouchHold,
  type TouchInput,
} from '../flight/touch.ts';
import { ACTION_NAMES } from '../shell/settings.ts';
import type { HudReadout } from './Hud.tsx';
import './touch.css';

/**
 * How far the stick travels from its centre, in CSS pixels.
 *
 * About the reach of a thumb's last joint: far enough that the turn-only
 * part in the middle can be held without burning by accident, near enough
 * that the rim is reached without the hand shifting.
 */
const STICK_TRAVEL = 50;

/**
 * How soon after a pointer comes up its own click arrives, at the outside.
 *
 * A browser sends it in the same moment; one that still waits to see whether
 * a tap is the first half of a double tap sends it about a third of a second
 * later. Nobody presses a button on the glass and then a key on the same
 * button inside a second.
 */
const CLICK_FOLLOWS_WITHIN_MS = 1000;

export function TouchHelm({
  input,
  readout,
}: {
  readonly input: TouchInput;
  readonly readout: HudReadout;
}): React.JSX.Element | null {
  // When everything is let go at once (the chart opened over the glass, the
  // page was hidden, the hull was lost) the controls are drawn afresh, so
  // that none of them is left looking held by a thumb whose lifting the
  // browser never reported. Before the two effects below, so that taking
  // the helm off the glass is not itself heard as a reason to draw it.
  const [drawn, setDrawn] = useState(0);
  useEffect(() => input.onRelease(() => setDrawn((count) => count + 1)), [input]);

  // A wreck answers to nothing, and a thumb still down on it must not be
  // waiting when the next hull comes up.
  const wreck = readout.wreck;
  useEffect(() => {
    if (wreck) input.releaseAll();
  }, [wreck, input]);
  // Nor when the helm is taken off the glass altogether.
  useEffect(() => () => input.releaseAll(), [input]);

  if (wreck) return null;

  const spooling = readout.spoolingTo !== '';
  const alongside = readout.landingProgress > 0;

  return (
    <div key={drawn} className="touch" onContextMenu={(event) => event.preventDefault()}>
      <Stick input={input} />

      <div className="touch__travel">
        {readout.hasBerths && (
          <Tap
            key="land"
            input={input}
            action="land"
            // Within reach and slow enough, a press takes her straight in.
            // Not lit while a lane is spooling: it would still do it, but
            // it is not what the captain is waiting for.
            ready={
              readout.berth !== undefined && !readout.berth.tooFast && !alongside && !spooling
            }
            disabled={alongside}
          />
        )}
        <Tap key="chart" input={input} action="chart" />
        {(readout.course !== '' || spooling) && (
          <Tap
            key="jump"
            input={input}
            action="jump"
            label={spooling ? 'Stand down' : undefined}
            ready={!spooling}
          />
        )}
        {readout.prize && (
          <Tap key="board" input={input} action="board" ready={!readout.prize.tooFast} />
        )}
      </div>

      <div className="touch__arms">
        <Tap input={input} action="cycleTarget" place="mark" disabled={readout.contacts === 0} />
        {readout.armed.racks && <Hold input={input} action="fireSecondary" place="racks" />}
        <Hold input={input} action="brake" place="brake" />
        {readout.armed.guns && <Hold input={input} action="firePrimary" place="guns" />}
      </div>
    </div>
  );
}

/**
 * Keep a touch's later events coming to the element it began on.
 *
 * A browser refuses this for a touch that has already ended, which a very
 * short tap can have by the time its first event is handled. Nothing is lost
 * by the refusal: such a touch has no later events to keep.
 */
function hold(element: Element, pointer: number): void {
  try {
    element.setPointerCapture(pointer);
  } catch {
    // Already gone.
  }
}

/**
 * The stick.
 *
 * A stretch of glass that is all of it: wherever the thumb comes down in
 * there is the stick's centre, and how far and which way the thumb then
 * moves is what it says (`stickUnder`). It is drawn with all of it on the
 * glass, which near an edge is not quite under the thumb; what it says is
 * measured from where the thumb landed all the same.
 *
 * Drawn by writing to the elements. It moves with every touch event, several
 * to a frame, and none of them is a reason to render.
 */
function Stick({ input }: { readonly input: TouchInput }): React.JSX.Element {
  const zone = useRef<HTMLDivElement | null>(null);
  const base = useRef<HTMLDivElement | null>(null);
  const knob = useRef<HTMLSpanElement | null>(null);
  /** The touch that has the stick, and where its centre stands in the zone. */
  const hand = useRef<{ pointer: number; x: number; y: number } | undefined>(undefined);
  /** Whether the thumb is out where the engine is asked for; see the two thresholds. */
  const burning = useRef(false);

  const rest = (): void => {
    hand.current = undefined;
    burning.current = false;
    input.centre();
    const at = base.current;
    if (at) {
      // Back to where the stylesheet keeps it.
      at.style.left = '';
      at.style.top = '';
      at.style.bottom = '';
      at.dataset.zone = 'rest';
    }
    if (knob.current) knob.current.style.transform = '';
  };

  const follow = (event: React.PointerEvent<HTMLDivElement>): void => {
    const held = hand.current;
    const within = zone.current;
    if (!held || !within || held.pointer !== event.pointerId) return;

    const box = within.getBoundingClientRect();
    const under = stickUnder(
      held,
      { x: event.clientX - box.left, y: event.clientY - box.top },
      STICK_TRAVEL,
    );
    // Past the rim the centre has come along behind the thumb.
    held.x = under.centre.x;
    held.y = under.centre.y;

    const reach = under.state.reach;
    input.steer(under.state.angle, reach);

    burning.current = reach >= (burning.current ? STICK_BURN_UNTIL : STICK_BURN_FROM);
    const at = base.current;
    if (at) {
      const stands = stickDrawnAt(under.centre, box.width, box.height, STICK_TRAVEL);
      at.style.left = `${(stands.x - STICK_TRAVEL).toFixed(1)}px`;
      at.style.top = `${(stands.y - STICK_TRAVEL).toFixed(1)}px`;
      at.style.bottom = 'auto';
      at.dataset.zone = burning.current ? 'burn' : reach >= STICK_DEADZONE ? 'turn' : 'held';
    }
    if (knob.current) {
      knob.current.style.transform = `translate(${under.offset.x.toFixed(1)}px, ${under.offset.y.toFixed(1)}px)`;
    }
  };

  const begin = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const within = zone.current;
    if (!within) return;
    if (hand.current !== undefined) {
      // One thumb has the stick, and a second touch in here is a palm. But a
      // thumb the browser took away without saying so (a swipe in from the
      // edge of a phone can do it) no longer holds anything, and must not
      // keep the stick from the next one for good.
      if (within.hasPointerCapture(hand.current.pointer)) return;
      rest();
    }

    // Every later event of this touch comes here, wherever the thumb goes.
    hold(within, event.pointerId);
    const box = within.getBoundingClientRect();
    // The centre is where the thumb landed, exactly: see `stickUnder`.
    hand.current = {
      pointer: event.pointerId,
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    };
    follow(event);
  };

  const end = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (hand.current?.pointer !== event.pointerId) return;
    rest();
  };

  return (
    <div
      ref={zone}
      className="touch__zone"
      role="application"
      aria-label="Helm. Push toward where she should point, and out to the rim to burn."
      onPointerDown={begin}
      onPointerMove={follow}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <div
        ref={base}
        className="touch__stick"
        data-zone="rest"
        style={{ '--touch-travel': `${String(STICK_TRAVEL)}px` } as React.CSSProperties}
      >
        {/* Where the turn-only part ends and the burn begins. */}
        <span
          className="touch__stick-burn"
          style={{ '--touch-burn-from': String(STICK_BURN_FROM) } as React.CSSProperties}
        />
        <span ref={knob} className="touch__stick-knob" />
      </div>
    </div>
  );
}

/**
 * A control that acts for as long as a thumb is on it.
 *
 * Down and up, not a click: a click is the thumb leaving, and the guns want
 * to know when it arrived.
 */
function Hold({
  input,
  action,
  place,
}: {
  readonly input: TouchInput;
  readonly action: TouchHold;
  /** Which seat of the cluster it has, so each stays put when another is absent. */
  readonly place: string;
}): React.JSX.Element {
  const press = (event: React.PointerEvent<HTMLButtonElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Held to the button, so a thumb that rolls off its edge is still on it.
    hold(event.currentTarget, event.pointerId);
    event.currentTarget.dataset.held = 'true';
    input.hold(action, true);
  };
  const release = (event: React.PointerEvent<HTMLButtonElement>): void => {
    delete event.currentTarget.dataset.held;
    input.hold(action, false);
  };

  return (
    <button
      type="button"
      className={`touch__button touch__button--hold touch__button--${place}`}
      // The engine, the guns and the lock have voices of their own.
      data-voice="own"
      data-action={action}
      aria-label={ACTION_NAMES[action]}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {TOUCH_LABELS[action]}
    </button>
  );
}

/**
 * A control that acts once each time it is pressed.
 *
 * When the pointer comes up on it, and not on a click. A browser makes a
 * click out of a lone finger only: with one thumb on the stick, the other
 * thumb's tap is a touch that lands and lifts and no click at all, and a
 * captain could not mark a hull or ask for a berth while steering.
 *
 * A click is still how a key presses a button that has the focus, and how
 * a screen reader presses anything, so a click acts too, unless it is the
 * one the browser sends after a pointer that has just been dealt with here.
 */
function Tap({
  input,
  action,
  label,
  place,
  ready = false,
  disabled = false,
}: {
  readonly input: TouchInput;
  readonly action: Edge;
  /** What it reads when that is not its usual word. */
  readonly label?: string | undefined;
  readonly place?: string;
  /** Lit: pressing it now does the thing the captain is waiting to do. */
  readonly ready?: boolean;
  readonly disabled?: boolean;
}): React.JSX.Element {
  /** The pointer that is down on the button, if one is. */
  const pressing = useRef<number | undefined>(undefined);
  /** When a pointer last came up here, on the clock its events are stamped by. */
  const liftedAt = useRef(Number.NEGATIVE_INFINITY);

  const act = (button: HTMLButtonElement): void => {
    input.tap(action);
    // Not left holding the focus: with a keyboard attached as well, the
    // next press of Space is the guns, and must not be this button again.
    button.blur();
  };
  const press = (event: React.PointerEvent<HTMLButtonElement>): void => {
    if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    hold(event.currentTarget, event.pointerId);
    pressing.current = event.pointerId;
    event.currentTarget.dataset.held = 'true';
  };
  const letGo = (event: React.PointerEvent<HTMLButtonElement>): boolean => {
    if (pressing.current !== event.pointerId) return false;
    pressing.current = undefined;
    delete event.currentTarget.dataset.held;
    return true;
  };
  const lift = (event: React.PointerEvent<HTMLButtonElement>): void => {
    if (!letGo(event)) return;
    // Whatever comes of it, this press is settled here and its click is not
    // a second one. That includes a thumb that slid off: a touch held to a
    // button sends its click there wherever it lifts.
    liftedAt.current = event.timeStamp;
    if (disabled) return;
    // A thumb that slid off before it lifted has thought better of it.
    const box = event.currentTarget.getBoundingClientRect();
    const on =
      event.clientX >= box.left
      && event.clientX <= box.right
      && event.clientY >= box.top
      && event.clientY <= box.bottom;
    if (on) act(event.currentTarget);
  };

  return (
    <button
      type="button"
      className={`touch__button${place === undefined ? '' : ` touch__button--${place}`}`}
      data-voice="own"
      data-action={action}
      data-ready={ready ? 'true' : undefined}
      aria-label={label ?? ACTION_NAMES[action]}
      disabled={disabled}
      onPointerDown={press}
      onPointerUp={lift}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      onClick={(event) => {
        // The click a browser sends after a pointer comes up follows it at
        // once; a key's or a screen reader's has no pointer before it.
        if (event.timeStamp - liftedAt.current < CLICK_FOLLOWS_WITHIN_MS) return;
        act(event.currentTarget);
      }}
    >
      {label ?? TOUCH_LABELS[action]}
    </button>
  );
}
