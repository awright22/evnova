/**
 * The flight HUD.
 *
 * A cockpit overlay: readouts anchored to the screen edges, nothing floating
 * in the middle of the view. The numeric readouts refresh on a slow interval
 * rather than every frame, because React re-rendering at 60 Hz would cost more
 * than the instrument is worth; the radar draws itself every frame.
 */

import { useEffect, useRef, useState, type RefObject } from 'react';

import type { TouchInput } from '../flight/touch.ts';
import { glassIsSmall } from '../shell/glass.ts';
import { formatRange } from './bearings.ts';
import { NoticeWatch, noticeIsLong } from './notice.ts';
import { TouchHelm } from './TouchHelm.tsx';
import './hud.css';

/** The marked hull's state, which the spec asks the interface to show. */
export interface TargetReadout {
  callsign: string;
  /** Distance in world units. */
  range: number;
  /** 0..1. */
  shield: number;
  /** 0..1. */
  integrity: number;
  hostile: boolean;
  patrol: boolean;
  posted: boolean;
}

/** What a contact is, in the words the interface uses for it. */
function describeContact(target: TargetReadout): string {
  if (target.hostile) return 'Unlettered';
  if (target.patrol) return 'Prize Court';
  if (target.posted) return 'Posted';
  return 'Free captain';
}

/** What the flight loop publishes for the HUD to read. */
export interface HudReadout {
  speed: number;
  heading: number;
  throttle: number;
  callsign: string;
  draught: string;
  system: string;
  contacts: number;
  rtt: number;
  linkOk: boolean;
  shield: number;
  shieldMax: number;
  /** Structure remaining, 0..1. */
  integrity: number;
  target: TargetReadout | undefined;
  /** The most recent refused intent, shown briefly as a designed state. */
  refusal: string | undefined;
  /** How many notices and refusals there have been: the same words twice are two. */
  refusalCount: number;
  /** That line is something the world said, and is headed as that. */
  refusalIsNews: boolean;
  /** What the captain has aboard and on account. */
  propellant: number;
  propellantCapacity: number;
  marks: number;
  /** The system a jump is spooling toward, empty when not spooling. */
  spoolingTo: string;
  /** The plotted course, empty when none. */
  course: string;
  /** Spool and approach, each 0..1. */
  spoolProgress: number;
  landingProgress: number;
  /** The nearest berth within reach, which is what L lands at. */
  berth:
    | {
        name: string;
        distance: number;
        tooFast: boolean;
        /** Marks L will pay the Court to be let alongside here, or 0. */
        settles: number;
      }
    | undefined;
  /** The berth the hull is being taken in to on its own helm, and how far off. */
  makingFor: { name: string; distance: number } | undefined;
  /**
   * A hull alongside that cannot run, and whether it can be boarded yet.
   *
   * Shown above a berth: a prize drifting beside you is the more urgent
   * thing, and a berth will still be there in a minute.
   */
  prize: { name: string; tooFast: boolean } | undefined;
  /** Marks the Prize Court has against this captain, 0 when it has none. */
  composition: number;
  /**
   * Whether the Court has posted this captain for it.
   *
   * Not the same as owing. A composition entered for a seizure is allowed
   * time, and until that runs out patrols hold their fire and the hull reads
   * as lawful to everybody: calling that "posted" told a captain they were
   * being hunted while nothing was hunting them.
   */
  posted: boolean;
  /** Whole seconds left to settle before being posted, 0 when not counting. */
  settleIn: number;
  /**
   * The captain's own hull is a wreck.
   *
   * It stays on the screen for a few seconds while it comes apart, and the
   * gauges go on reading what it was — but nothing it could be asked to do
   * can be done any more, so the offers come down.
   */
  wreck: boolean;
  /**
   * Whether there is a berth in this sky to be taken in to. There is none on
   * the range, and a control that offers one there offers nothing.
   */
  hasBerths: boolean;
  /**
   * What the hull carries to fire, by trigger. The on-screen helm draws a
   * button for each trigger that has something on it and none for the rest.
   */
  armed: { guns: boolean; racks: boolean };
}

/**
 * What the captain presses for each thing the travel line offers.
 *
 * The name of a key, or the word on a button of the on-screen helm, so the
 * line names the control the captain actually has.
 */
export interface HudPrompts {
  readonly land: string;
  readonly board: string;
  readonly jump: string;
  /** How the captain takes the helm back from a berth's pilot. */
  readonly takeBack: string;
}

export function Hud({
  readout,
  radarRef,
  prompts,
  touch,
}: {
  readout: RefObject<HudReadout>;
  radarRef: RefObject<HTMLCanvasElement | null>;
  prompts: HudPrompts;
  /** The on-screen helm's input, when the helm is drawn on the glass. */
  touch?: TouchInput | undefined;
}): React.JSX.Element {
  const [shown, setShown] = useState<HudReadout>({ ...readout.current });
  // On a small glass a notice stands down once there has been time to read
  // it: see `notice.ts`. On any other it stays until something clears it.
  const [noticeRead, setNoticeRead] = useState(false);
  const notices = useRef(new NoticeWatch());

  // 10 Hz is faster than anyone reads a number and far cheaper than a frame.
  useEffect(() => {
    const timer = setInterval(() => {
      const next = { ...readout.current };
      setShown(next);
      // Watched on every glass, so that one made small part way through a
      // notice knows how long that notice has been up.
      const read = notices.current.isRead(next.refusal, next.refusalCount, performance.now());
      setNoticeRead(read && glassIsSmall(window.innerWidth, window.innerHeight));
    }, 100);
    return () => clearInterval(timer);
  }, [readout]);

  const link = shown.linkOk ? `${Math.round(shown.rtt)}` : '--';

  return (
    <div className="hud" aria-hidden="false">
      <header className="hud__corner hud__corner--tl panel">
        <div className="hud__identity">
          <span className="hud__callsign">{shown.callsign}</span>
          <span className="label">{shown.draught}</span>
        </div>
        <div className="hud__system">
          <span className="label">System</span>
          <span className="hud__system-name">{shown.system}</span>
        </div>
        <div className="hud__purse">
          <span className="label">Purse</span>
          <span className="hud__purse-value data">{formatMarks(shown.marks)}</span>
          <span className="micro">M</span>
        </div>
        {shown.composition > 0 &&
          (shown.posted || shown.settleIn <= 0 ? (
            <div className="hud__posted" role="status">
              <span className="label">Posted</span>
              <span className="hud__posted-value data">{formatMarks(shown.composition)}</span>
              <span className="micro">M owing</span>
            </div>
          ) : (
            // Owed and not yet a warrant. The Court's colour for a notice,
            // not the one for being hunted, and the time left where the eye
            // already is: it is the only clock in the game a captain is
            // racing, and it runs out into the block above.
            <div className="hud__posted hud__posted--allowed" role="status">
              <span className="label">Composition</span>
              <span className="hud__posted-value data">{formatMarks(shown.composition)}</span>
              <span className="micro">
                M &middot; posted in <span className="data">{formatClock(shown.settleIn)}</span>
              </span>
            </div>
          ))}
      </header>

      <div className="hud__corner hud__corner--tr panel">
        <Reading label="Link" value={link} unit="ms" />
        <Reading label="Contacts" value={String(shown.contacts)} />
      </div>

      {shown.target && <TargetPanel target={shown.target} />}

      {shown.refusal !== undefined && (
        <div
          className={
            'hud__refusal panel'
            + (shown.refusalIsNews ? ' hud__refusal--news' : '')
            + (noticeIsLong(shown.refusal) ? ' hud__refusal--long' : '')
            + (noticeRead ? ' hud__refusal--read' : '')
          }
          role="status"
          aria-hidden={noticeRead}
        >
          <span className="micro">{shown.refusalIsNews ? 'Notice' : 'Refused'}</span>
          <span>{shown.refusal}</span>
        </div>
      )}

      <div className="hud__corner hud__corner--bl panel">
        <div className="hud__speed">
          <span className="label">Speed</span>
          <span className="hud__speed-value">{Math.round(shown.speed)}</span>
          <span className="micro">u/s</span>
        </div>
        <div className="hud__row">
          <Reading label="Heading" value={formatHeading(shown.heading)} unit="&deg;" />
          <Throttle value={shown.throttle} />
        </div>
        <div className="hud__bars">
          <Gauge
            label="Shield"
            value={shown.shieldMax > 0 ? shown.shield / shown.shieldMax : 0}
            tone="shield"
            readout={`${Math.round(shown.shield)}`}
          />
          <Gauge
            label="Structure"
            value={shown.integrity}
            tone={shown.integrity < 0.35 ? 'danger' : 'hull'}
            readout={`${Math.round(shown.integrity * 100)}%`}
          />
          <Gauge
            label="Propellant"
            value={
              shown.propellantCapacity > 0 ? shown.propellant / shown.propellantCapacity : 0
            }
            tone={
              shown.propellantCapacity > 0 && shown.propellant / shown.propellantCapacity < 0.2
                ? 'danger'
                : 'hull'
            }
            readout={`${shown.propellant}`}
          />
        </div>
      </div>

      <TravelBanner readout={shown} prompts={prompts} />

      <div className="hud__corner hud__corner--br">
        <div className="hud__radar panel">
          <canvas ref={radarRef} className="hud__radar-canvas" />
        </div>
        <span className="micro hud__radar-label">Scope</span>
        {/*
          The count of contacts and the link, said again under the scope. On
          a small glass their own plate is not drawn, and these are.
        */}
        <span className="micro hud__radar-link">
          Contacts <span className="data">{shown.contacts}</span>
        </span>
        <span className="micro hud__radar-link">
          Link <span className="data">{link}</span> ms
        </span>
      </div>

      {touch && <TouchHelm input={touch} readout={shown} />}
    </div>
  );
}

/**
 * What travel is available or under way, in the one place the eye already goes
 * for state it did not ask for. Only one of the three can be true at a time:
 * spooling outranks an approach, and an approach outranks an offer to land.
 */
function TravelBanner({
  readout,
  prompts,
}: {
  readout: HudReadout;
  prompts: HudPrompts;
}): React.JSX.Element | null {
  // A wreck is offered nothing. The hull is still on the screen while it
  // comes apart and a berth may well be in reach of where it stopped, but
  // "L to come alongside" is an offer the server will refuse, and the claim
  // screen is already saying where the captain is actually going.
  if (readout.wreck) return null;

  if (readout.spoolingTo !== '') {
    return (
      <div className="hud__travel panel hud__travel--spooling" role="status">
        <span className="micro">Spooling</span>
        <span className="hud__travel-name">{readout.spoolingTo}</span>
        <Progress value={readout.spoolProgress} />
        <span className="micro">Hold course clear of traffic</span>
      </div>
    );
  }

  if (readout.landingProgress > 0) {
    return (
      <div className="hud__travel panel hud__travel--landing" role="status">
        <span className="micro">Coming alongside</span>
        <Progress value={readout.landingProgress} />
      </div>
    );
  }

  if (readout.makingFor) {
    return (
      <div className="hud__travel panel hud__travel--landing" role="status">
        <span className="micro">Making for</span>
        <span className="hud__travel-name">{readout.makingFor.name}</span>
        <span className="micro">
          <span className="data">{formatRange(readout.makingFor.distance)}</span> off &middot;{' '}
          {prompts.takeBack} takes her back
        </span>
      </div>
    );
  }

  if (readout.prize) {
    return (
      <div className="hud__travel panel" role="status">
        <span className="micro">Adrift</span>
        <span className="hud__travel-name">{readout.prize.name}</span>
        {readout.prize.tooFast ? (
          <span className="micro hud__travel-hint">Match speeds to put a party across</span>
        ) : (
          <span className="micro">
            <kbd className="hud__key">{prompts.board}</kbd> to board her
          </span>
        )}
      </div>
    );
  }

  if (readout.berth) {
    return (
      <div className="hud__travel panel" role="status">
        <span className="micro">In reach</span>
        <span className="hud__travel-name">{readout.berth.name}</span>
        {readout.berth.tooFast ? (
          <span className="micro hud__travel-hint">
            Too fast to come alongside &middot; <kbd className="hud__key">{prompts.land}</kbd> and
            she is brought to
          </span>
        ) : readout.berth.settles > 0 ? (
          <span className="micro hud__travel-hint">
            <kbd className="hud__key">{prompts.land}</kbd> settles{' '}
            <span className="data">{formatMarks(readout.berth.settles)}</span> with the Court and
            comes alongside
          </span>
        ) : (
          <span className="micro">
            <kbd className="hud__key">{prompts.land}</kbd> to come alongside
          </span>
        )}
      </div>
    );
  }

  if (readout.course !== '') {
    return (
      <div className="hud__travel panel" role="status">
        <span className="micro">Course</span>
        <span className="hud__travel-name">{readout.course}</span>
        <span className="micro">
          <kbd className="hud__key">{prompts.jump}</kbd> to spool
        </span>
      </div>
    );
  }

  return null;
}

/** A continuous bar, for a wait with an end the captain is watching. */
function Progress({ value }: { value: number }): React.JSX.Element {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div
      className="hud__progress"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span className="hud__progress-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** The mark: who, how far, and what is left of them. */
function TargetPanel({ target }: { target: TargetReadout }): React.JSX.Element {
  return (
    <div className={`hud__target panel${target.hostile ? ' hud__target--hostile' : ''}`}>
      <div className="hud__target-head">
        <span className="hud__target-name">{target.callsign}</span>
        <span className="micro">{describeContact(target)}</span>
      </div>
      <div className="hud__target-row">
        <span className="label">Range</span>
        <span className="hud__target-range data">{Math.round(target.range)}</span>
        <span className="micro">u</span>
      </div>
      <Gauge label="Shield" value={target.shield} tone="shield" />
      <Gauge
        label="Structure"
        value={target.integrity}
        tone={target.integrity < 0.35 ? 'danger' : 'hull'}
      />
    </div>
  );
}

/**
 * A segmented gauge.
 *
 * Segments rather than a continuous bar: this is an instrument, and a reading
 * you can count is easier to compare at a glance than one you have to measure.
 */
function Gauge({
  label,
  value,
  tone,
  readout,
}: {
  label: string;
  value: number;
  tone: 'shield' | 'hull' | 'danger';
  readout?: string;
}): React.JSX.Element {
  const segments = 12;
  const lit = Math.round(Math.max(0, Math.min(1, value)) * segments);
  return (
    <div className="hud__gauge">
      <span className="label">{label}</span>
      <div
        className={`hud__gauge-track hud__gauge-track--${tone}`}
        role="img"
        aria-label={`${label} ${Math.round(value * 100)} percent`}
      >
        {Array.from({ length: segments }, (_, i) => (
          <span key={i} className={i < lit ? 'hud__seg hud__seg--lit' : 'hud__seg'} />
        ))}
      </div>
      {readout !== undefined && <span className="hud__gauge-readout data">{readout}</span>}
    </div>
  );
}

function Reading({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}): React.JSX.Element {
  return (
    <div className="hud__reading">
      <span className="label">{label}</span>
      <span className="hud__reading-value">
        {value}
        {unit !== undefined && <span className="micro hud__unit" dangerouslySetInnerHTML={{ __html: unit }} />}
      </span>
    </div>
  );
}

/** A segmented gauge rather than a progress bar: this is an instrument. */
function Throttle({ value }: { value: number }): React.JSX.Element {
  const segments = 8;
  const lit = Math.round(value * segments);
  return (
    <div className="hud__reading">
      <span className="label">Burn</span>
      <div className="hud__throttle" role="img" aria-label={`Throttle ${Math.round(value * 100)}%`}>
        {Array.from({ length: segments }, (_, i) => (
          <span key={i} className={i < lit ? 'hud__seg hud__seg--lit' : 'hud__seg'} />
        ))}
      </div>
    </div>
  );
}

/** Marks are counted in thousands, written with a thin space, never a comma. */
function formatMarks(marks: number): string {
  return String(Math.round(marks)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
}

/** Seconds as a clock a captain can read at a glance: 1:32, 0:07. */
function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function formatHeading(radians: number): string {
  // Compass-style: 0 is the system's +x axis, increasing clockwise on screen.
  let degrees = (radians * 180) / Math.PI;
  degrees = ((degrees % 360) + 360) % 360;
  return String(Math.round(degrees)).padStart(3, '0');
}
