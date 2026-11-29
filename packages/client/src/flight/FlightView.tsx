/**
 * The flight view.
 *
 * Mounts the Pixi renderer, owns the frame loop, and bridges it to the HUD.
 * The loop's order is the netcode contract: tick the predictor, send exactly
 * the inputs it asked for, then read positions and draw.
 */

import { Application } from 'pixi.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BOARDING_RANGE,
  BOARDING_SPEED,
  LANDING_RANGE,
  LANDING_SPEED,
  PROJECTILE_KIND,
  arriveAt,
  content,
  deriveStats,
  leadPoint,
  placeAll,
  speedOf,
  type ClaimState,
  type SystemDef,
} from '@marque/shared';

import type { AudioMix } from '../audio/mix.ts';
import { sharedMix } from '../audio/shared.ts';
import { playNotice } from '../audio/notices.ts';
import { Hint } from '../shell/Hint.tsx';
import { keyName } from '../shell/Settings.tsx';
import { glassIsSmall } from '../shell/glass.ts';
import {
  helmIsOnScreen,
  motionIsReduced,
  type Action,
  type Binding,
} from '../shell/settings.ts';
import { CombatAudio } from '../audio/combat.ts';
import { EngineSound } from '../audio/engine.ts';
import { flightAudio, type FlightAudio } from '../audio/flight.ts';
import { isRegion, startMusic, type Music } from '../audio/music.ts';
import { Hud, type HudPrompts, type HudReadout } from '../hud/Hud.tsx';
import { BearingRing, SMALL_GLASS_RING, type Bearing } from '../hud/bearings.ts';
import { drawRadar, type RadarContact } from '../hud/radar.ts';
import { Session } from '../net/session.ts';
import { keepScreenOn } from './awake.ts';
import { presses, type Edge } from './edges.ts';
import { KeyboardInput } from './input.ts';
import { GamepadInput, mergeIntents } from './gamepad.ts';
import { TOUCH_LABELS, TouchInput } from './touch.ts';
import { palette } from './palette.ts';
import { HullBook } from './hulls.ts';
import { Effects } from './effects.ts';
import { hullTaken } from './lane/taken.ts';
import {
  Scene,
  type BeamFrame,
  type RockFrame,
  type CanisterFrame,
  type ProjectileFrame,
  type ShipFrame,
} from './scene.ts';
import './flight.css';

export interface FlightViewProps {
  readonly room: Parameters<typeof Session.attach>[0];
  /** What the captain has, for the instruments. */
  readonly purse: {
    marks: number;
    propellant: number;
    propellantCapacity: number;
    jumpCost: number;
    /** Marks the Prize Court has against this captain. */
    composition: number;
    /** When its allowance on that runs out, by `performance.now()`; 0 for none. */
    settleBy?: number;
  };
  readonly notice: string | undefined;
  /** How many notices there have been, so the same words twice are two. */
  readonly noticeCount?: number;
  /**
   * Asked for when the view has to be built again from nothing, because the
   * browser took its graphics away and gave them back empty. Whoever mounts
   * the view answers by mounting a new one.
   */
  readonly onRebuild?: () => void;
  /** Whether that notice is something the world said, and not a refusal. */
  readonly noticeIsNews?: boolean;
  /**
   * Whether this sky is the range.
   *
   * A hull that comes apart out there is handed back sound and nothing is
   * lost with it, so none of what a loss sets in motion may start: no panel
   * from the Hall, no shore held, no starter hull spoken of.
   */
  readonly onRange?: boolean;
  /** The system the captain has plotted for, if any. J spools for it. */
  readonly course: string | undefined;
  /** The plotted system's in-world name, for the instruments. */
  readonly courseName: string | undefined;
  onLand: (portId: string) => void;
  /**
   * The captain has read what the loss cost and is ready for the berth the
   * server already put them on.
   */
  onGoAshore: () => void;
  /** This captain's own hull has just been written off. */
  onLost: () => void;
  onOpenChart: () => void;
  /** Spool for the plotted course. False when nothing is plotted. */
  onJump: () => boolean;
  onCancelJump: () => void;
  /** True while the chat composer has the keyboard. */
  readonly composing: boolean;
  /**
   * True while something is laid over the whole glass, such as the chart.
   *
   * The on-screen helm stands down under it: a thumb that was on the stick
   * when the chart opened comes up over the chart, where nothing would hear
   * it, and the hull would burn on underneath.
   */
  readonly covered?: boolean;
  /**
   * Callsigns of the captains sailing in convoy with this one.
   *
   * By callsign because that is what a hull in the simulation carries: the
   * room's ships know who they are, not which account they belong to.
   */
  readonly convoy: ReadonlySet<string>;
  /**
   * The captain's key bindings, from the settings screen.
   *
   * Changing them while flying rebinds in place rather than rebuilding the
   * renderer, so the hull keeps its position and the backdrop keeps its stars.
   */
  readonly bindings: Record<Action, Binding>;
  /**
   * Called once the hull is genuinely moving.
   *
   * The ticket's first endorsement. Reported from here because this is the
   * only place that knows what the hull is doing: the server's patch rate
   * is low enough that a captain can burn and stop between two of them.
   */
  onUnderWay?: () => void;
  /**
   * How the captain came to be in this sky, which is how the view opens:
   * out of a lane, off a berth, or onto the link for the first time.
   */
  readonly entry?: 'arrival' | 'launch' | 'link';
}

export function FlightView({
  room,
  purse,
  notice,
  noticeCount,
  noticeIsNews,
  onRebuild,
  onRange,
  course,
  courseName,
  onLand,
  onGoAshore,
  onLost,
  onOpenChart,
  onJump,
  onCancelJump,
  composing,
  covered = false,
  convoy,
  bindings,
  onUnderWay,
  entry = 'link',
}: FlightViewProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  /** Drawn over the sky by the frame loop: a lane's whiteout, a berth's iris. */
  const veilRef = useRef<HTMLDivElement | null>(null);
  /** Where the bearings are hung: chevrons toward what is off the glass. */
  const bearingsRef = useRef<HTMLDivElement | null>(null);
  /** What the view opens from: held shut until there is a sky behind it. */
  const entryRef = useRef<HTMLDivElement | null>(null);
  /**
   * How this view opens, settled when it does: the shell's idea of where the
   * captain came from moves on as soon as they are here, and the opening must
   * not start again when it does. With motion held back there is no white
   * and no iris, only the sky coming up.
   */
  const opening = useMemo(() => (motionIsReduced() && entry !== 'link' ? 'still' : entry), []);
  const radarRef = useRef<HTMLCanvasElement | null>(null);
  const readoutRef = useRef<HudReadout>({
    speed: 0,
    heading: 0,
    throttle: 0,
    callsign: '',
    draught: '',
    prize: undefined,
    system: '',
    contacts: 0,
    rtt: 0,
    linkOk: false,
    shield: 0,
    shieldMax: 0,
    integrity: 1,
    target: undefined,
    refusal: undefined,
    refusalCount: 0,
    refusalIsNews: false,
    makingFor: undefined,
    propellant: 0,
    propellantCapacity: 0,
    marks: 0,
    composition: 0,
    posted: false,
    settleIn: 0,
    wreck: false,
    spoolingTo: '',
    course: '',
    spoolProgress: 0,
    landingProgress: 0,
    berth: undefined,
    hasBerths: false,
    armed: { guns: false, racks: false },
  });

  /**
   * The on-screen helm's input, where the helm is drawn on the glass.
   *
   * Settled when the view is mounted, like the renderer's own settings: the
   * shell remounts the view when the setting changes, and nobody is flying
   * while the settings are open.
   */
  const touch = useMemo(() => (helmIsOnScreen() ? new TouchInput() : undefined), []);
  useEffect(() => {
    if (covered) touch?.releaseAll();
  }, [covered, touch]);

  // A phone's screen is kept on while she is in the sky: see `awake.ts`.
  useEffect(() => (touch ? keepScreenOn() : undefined), [touch]);

  // What the travel line calls each control: the word on a button of the
  // on-screen helm, or the key the captain has actually bound.
  const prompts = useMemo<HudPrompts>(() => {
    if (touch) {
      return {
        land: TOUCH_LABELS.land,
        board: TOUCH_LABELS.board,
        jump: TOUCH_LABELS.jump,
        takeBack: 'the stick',
      };
    }
    const bound = (binding: Binding): string => keyName(binding[0] !== '' ? binding[0] : binding[1]);
    return {
      land: bound(bindings.land),
      board: bound(bindings.board),
      jump: bound(bindings.jump),
      takeBack: 'any helm key',
    };
  }, [touch, bindings]);

  const [failure, setFailure] = useState<string | undefined>(undefined);

  /**
   * Whether anything adrift has ever been alongside this session.
   *
   * Boarding is the one system a captain cannot go and look at: it only
   * exists when a hull with its engines gone happens to be within reach. So
   * its note waits for that to actually happen, once, and then never again.
   */
  const [prizeAlongside, setPrizeAlongside] = useState(false);
  const sawPrize = useRef(false);
  const [writtenOff, setWrittenOff] = useState<WrittenOff | undefined>(undefined);
  /**
   * The same thing the frame loop can read.
   *
   * The loop runs off refs, not state, and it is the loop that decides what
   * the refusal line says. Clearing `lastRefusal` once when the hull goes
   * only takes down the refusal that was already there — the next one to
   * arrive while the panel is up puts the line straight back, which is how
   * "The port declined that" came to be sitting under "Written off at
   * Parity" again, on the screen the avoid list was written about.
   */
  const writtenOffRef = useRef(false);

  // The frame loop is started once; these keep it reading current values
  // rather than the ones captured when it started.
  const keyboardRef = useRef<KeyboardInput | undefined>(undefined);

  // Rebind in place when the settings change, rather than tearing the
  // renderer down: the captain is mid-flight when they open the settings.
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;
  useEffect(() => {
    keyboardRef.current?.rebind(bindings);
  }, [bindings]);

  // Something else has the keyboard: let go of anything held, so a key down
  // when the composer opened does not fly the ship through the conversation.
  useEffect(() => {
    if (composing) keyboardRef.current?.releaseAll();
  }, [composing]);

  // Read through a ref: the draw loop runs outside React and a new Set on
  // every render would rebuild the effect that owns the renderer.
  const convoyRef = useRef(convoy);
  convoyRef.current = convoy;

  const liveRef = useRef({
    purse,
    notice,
    noticeCount,
    noticeIsNews,
    onRebuild,
    onRange,
    course,
    courseName,
    onLand,
    onOpenChart,
    onJump,
    onCancelJump,
    onUnderWay,
  });
  liveRef.current = {
    purse,
    notice,
    noticeCount,
    noticeIsNews,
    onRebuild,
    onRange,
    course,
    courseName,
    onLand,
    onOpenChart,
    onJump,
    onCancelJump,
    onUnderWay,
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let app: Application | undefined;
    let scene: Scene | undefined;
    let bearings: BearingRing | undefined;
    /** The berth the hull is being taken in to, when the captain has asked. */
    let helm: { portId: string; asked: boolean; askedAt?: number } | undefined;
    let session: Session | undefined;
    let keyboard: KeyboardInput | undefined;
    // One pad reader for the view. It asks the browser each frame rather
    // than listening for connect events, because a pad that was plugged in
    // before the page loaded fires no event at all.
    const pad = new GamepadInput();
    let mix: AudioMix | undefined;
    let engine: EngineSound | undefined;
    let combat: CombatAudio | undefined;
    let music: Music | undefined;
    let hull: FlightAudio | undefined;
    /** Stops waiting for the gesture that starts the audio, once it has come or the view has gone. */
    let stopWaitingForAudio = (): void => undefined;
    let stopLettingGo = (): void => undefined;
    let stopWatchingGraphics = (): void => undefined;
    /** Beams that were sounding last frame, so the ones that stopped are let go. */
    const heldBeams = new Set<string>();
    let frame = 0;
    /**
     * Let the view open: once, when there is a sky to open onto.
     *
     * The white a lane leaves, the iris off a berth and the dark of the link
     * each lift to show the sky, and each used to start lifting the moment
     * the view was mounted. The sky is not there yet at that moment: the
     * worlds and the backdrop are baked first, which is a fraction of a
     * second on a good machine and more than the whole fade on a poor one.
     * A recording of a jump on this one showed the white lift onto nothing
     * and the far system arrive afterwards, all at once. So the opening is
     * held shut until the scene has drawn a frame with the hull in it.
     */
    let opened = false;
    const open = (): void => {
      if (opened) return;
      opened = true;
      const entry = entryRef.current;
      entry?.classList.remove('flight__entry--held');
      entry?.classList.add('flight__entry--open');
    };
    // And not for ever. If the sky has not come in this long something is
    // wrong, and whatever the view has to say about it is under the cover.
    const openAnyway = setTimeout(open, ENTRY_HELD_MS);
    /** The lane being spooled for on the last frame, for the spool's edges. */
    let lastSpoolTo = '';
    let lastSpoolProgress = 0;
    /** The turn being held on the last frame, for the manoeuvring jets. */
    let lastTurn: -1 | 0 | 1 = 0;

    const start = async (): Promise<void> => {
      const { systems, blueprints: catalogue, modules, tuning } = content();
      // Reads like the catalogue, and learns a hull somebody built the first
      // time one shows up on the wire.
      const blueprints = new HullBook(catalogue, modules, tuning);

      session = await Session.attach(room, blueprints);
      if (disposed) return;

      const shieldCapacities = new Map<string, number>();
      const muzzleSpeeds = new Map<string, number>();
      const intactStructure = new Map<string, number>();

      /** Structure remaining, against the draught's intact total. */
      const integrityOf = (frame: ShipFrame): number => {
        let total = intactStructure.get(frame.blueprint) ?? 0;
        if (total === 0) {
          const bp = blueprints.get(frame.blueprint);
          for (const placement of bp?.placements ?? []) {
            total += modules.get(placement.moduleId)?.hitPoints ?? 0;
          }
          intactStructure.set(frame.blueprint, total);
        }
        if (total <= 0) return 0;
        let left = 0;
        for (const hp of frame.moduleHp) left += hp;
        return Math.max(0, Math.min(1, left / total));
      };
      const system: SystemDef =
        systems.get(room.state.systemId) ?? [...systems.values()][0]!;

      app = new Application();
      await app.init({
        resizeTo: host,
        backgroundColor: palette().void,
        // No multisampling on the main canvas. Ship textures are rendered with
        // antialiasing into their own targets, and the backdrop is points and
        // noise, so MSAA here buys almost nothing and costs a full-screen
        // resolve every frame.
        antialias: false,
        // Match the display so 1px rules stay 1px. A phone has three device
        // pixels to the CSS pixel and a small processor to fill them with.
        // Two is still twice a desktop's one, and four ninths of the pixels
        // to shade.
        resolution: touch
          ? Math.min(window.devicePixelRatio || 1, MOST_PIXELS_ON_TOUCH)
          : window.devicePixelRatio || 1,
        autoDensity: true,
        preference: 'webgl',
      });
      if (disposed) {
        app.destroy(true);
        return;
      }

      host.appendChild(app.canvas);

      // A browser can take a page's graphics away and give them back empty;
      // a phone's does it to a page that has been in the background. The
      // renderer picks the new context up by itself, and what is drawn every
      // frame comes back with it. What was drawn once and kept does not:
      // tried here, the sky came back as stars and a hull, with no world, no
      // ring and no cloud behind them. So the view asks to be built again
      // from nothing, which is the one path that draws all of it.
      const canvas = app.canvas;
      const graphicsBack = (): void => {
        if (!disposed) liveRef.current.onRebuild?.();
      };
      canvas.addEventListener('webglcontextrestored', graphicsBack);
      stopWatchingGraphics = () => canvas.removeEventListener('webglcontextrestored', graphicsBack);

      // The setting first, then what the browser asks for.
      const reducedMotion = motionIsReduced();
      scene = new Scene(app.renderer, system, blueprints, modules, reducedMotion);
      scene.resize(app.screen.width, app.screen.height);
      if (entry === 'launch') scene.launchedFromBerth();
      bearings = bearingsRef.current ? new BearingRing(bearingsRef.current) : undefined;
      app.stage.addChild(scene.root);

      keyboard = new KeyboardInput(window, bindingsRef.current);
      keyboardRef.current = keyboard;

      // A page that is put away draws no more frames, so no frame would tell
      // the room the controls had been let go, and the room goes on with the
      // last input it had: a phone locked in the middle of a burn burned on,
      // and so did a tab left for another with a key down. So when the page
      // goes, every hand lets go and one input that asks for nothing is sent
      // there and then.
      const letGo = (): void => {
        if (disposed) return;
        keyboard?.releaseAll();
        touch?.releaseAll();
        session?.rest();
      };
      const onHidden = (): void => {
        if (document.visibilityState === 'hidden') letGo();
      };
      document.addEventListener('visibilitychange', onHidden);
      window.addEventListener('pagehide', letGo);
      window.addEventListener('blur', letGo);
      stopLettingGo = () => {
        document.removeEventListener('visibilitychange', onHidden);
        window.removeEventListener('pagehide', letGo);
        window.removeEventListener('blur', letGo);
      };

      // Browsers refuse to start audio without a gesture, and do not agree
      // about what one is. A key going down is one everywhere. A finger going
      // down is not one in Safari, where it is the finger coming up that
      // counts. So the mix is asked to start on each kind until it has, and
      // only then is anything built on it.
      const startAudio = (): void => {
        if (disposed || engine) return;
        // The one mix for the session, so the volume settings reach it and
        // the port screens' own sounds come out of the same buses.
        mix ??= sharedMix();
        const starting = mix;
        void starting.unlock().then(
          () => {
            if (disposed || engine || !starting.running) return;
            stopWaitingForAudio();
            engine = new EngineSound(starting);
            combat = new CombatAudio(starting);
            hull = flightAudio();
            // The hull is already alongside when a captain lands and launches
            // again, so the clamps letting go belong to the view starting,
            // not to a key. Nothing is heard if the view started in flight.
            if (room.state.ships.get(session!.sessionId)?.landingProgress ?? 0) {
              hull?.launch();
            }
            // The region's bed. Started here rather than at the title, because
            // this is the first gesture: a browser will not sound a note before
            // one, and a drone that fails to start is worse than a late one.
            if (isRegion(system.region)) music = startMusic(starting, system.region);
          },
          // Refused for now. The next gesture asks again.
          () => undefined,
        );
      };
      for (const gesture of AUDIO_GESTURES) window.addEventListener(gesture, startAudio);
      stopWaitingForAudio = () => {
        for (const gesture of AUDIO_GESTURES) window.removeEventListener(gesture, startAudio);
      };

      const self0 = session.predicted;
      scene.camera.jumpTo(self0.x, self0.y);

      const frames: ShipFrame[] = [];
      const contacts: RadarContact[] = [];
      const stepLog: number[] = [];
      const knownRounds = new Set<string>();
      /**
       * Hulls already in the sky, so a new one can be heard arriving.
       *
       * Seeded on the first frame rather than empty: joining a system with
       * six hulls in it should not sound six beacons at once.
       */
      const knownShips = new Set<string>();
      let skyKnown = false;
      let lastMark = '';
      let lastNow = performance.now();

      // Effects live in world space, under the same camera transform as hulls.
      const effects = new Effects(`fx:${session.sessionId}`, reducedMotion);
      // Graphics quality scales the effects down and never the gameplay, as
      // spec section 3 requires: the same fight, drawn thinner.
      effects.setDensity(document.documentElement.dataset.quality === 'plain' ? 0.4 : 1);
      scene.useEffects(effects);

      // Shield capacity for the bubble, and muzzle speed for the lead mark,
      // both derived from the same data the server used.
      const shieldCapacityOf = (blueprintId: string): number => {
        const cached = shieldCapacities.get(blueprintId);
        if (cached !== undefined) return cached;
        const bp = blueprints.get(blueprintId);
        const value = bp ? deriveStats(placeAll(bp.placements, modules), tuning).shieldCapacity : 0;
        shieldCapacities.set(blueprintId, value);
        return value;
      };

      const muzzleSpeedOf = (blueprintId: string): number => {
        const cached = muzzleSpeeds.get(blueprintId);
        if (cached !== undefined) return cached;
        const bp = blueprints.get(blueprintId);
        let best = 0;
        for (const placement of bp?.placements ?? []) {
          const weapon = modules.get(placement.moduleId)?.weapon;
          if (weapon && weapon.homing === undefined) {
            best = Math.max(best, weapon.projectileSpeed);
          }
        }
        muzzleSpeeds.set(blueprintId, best);
        return best;
      };

      // Which triggers the hull has anything on, for the on-screen helm. The
      // server fires racks on the second trigger and every other mount that
      // fires at all on the first; a beam or a rig is held on the first too.
      const armament = new Map<string, { guns: boolean; racks: boolean }>();
      const armedOf = (blueprintId: string): { guns: boolean; racks: boolean } => {
        const cached = armament.get(blueprintId);
        if (cached) return cached;
        const armed = { guns: false, racks: false };
        for (const placement of blueprints.get(blueprintId)?.placements ?? []) {
          const type = modules.get(placement.moduleId)?.type;
          if (type === 'rack') armed.racks = true;
          else if (type === 'weapon' || type === 'turret' || type === 'beam' || type === 'mining') {
            armed.guns = true;
          }
        }
        armament.set(blueprintId, armed);
        return armed;
      };

      // A fixed gun needs leading, so the interface shows where to aim.
      scene.leadPointOf = (selfFrame, mark) => {
        const speed = muzzleSpeedOf(selfFrame.blueprint);
        if (speed <= 0) return undefined;
        return leadPoint(
          selfFrame.x,
          selfFrame.y,
          mark.x,
          mark.y,
          mark.vx - selfFrame.vx,
          mark.vy - selfFrame.vy,
          speed,
        );
      };

      // Impacts and write-offs are presentation: the outcome already happened
      // on the server, and these only decide what it looks like.
      session.on('impact', (payload) => {
        const event = payload as {
          x: number;
          y: number;
          shielded: boolean;
          targetId: string;
          kind: number;
          disabled: boolean;
        };

        // Point defense reports the round it shot down, which has no hull, no
        // target and no damage. Nothing else in this handler applies to it:
        // sparks on a hull or a shake would say the captain took a hit.
        if (event.kind === PROJECTILE_KIND.defense) {
          effects.defenseIntercept(event.x, event.y);
          combat?.play('intercept', event.x, event.y);
          return;
        }

        const victim = session!.shipViews().find((v) => v.id === event.targetId);
        const normal = victim ? Math.atan2(event.y - victim.y, event.x - victim.x) : 0;
        const mine = event.targetId === session!.sessionId;

        if (event.shielded) {
          effects.shieldHit(event.x, event.y, normal);
          scene!.shieldStruck(event.targetId, event.x, event.y);
          combat?.play('shieldHit', event.x, event.y);
          // Taking a hit is felt, not just seen. Shields absorb most of it.
          if (mine) scene!.camera.impact(0.25);
        } else {
          effects.hullHit(event.x, event.y, normal);
          combat?.play('hullHit', event.x, event.y);
          if (mine) scene!.camera.impact(0.6);
        }

        if (event.disabled) {
          combat?.play('moduleDisabled', event.x, event.y);
          if (mine) scene!.camera.impact(0.8);
        }
      });

      // Deliberately not cleared here. `respawned` is the server saying the
      // wreck is off the books and the captain is standing on a berth, which
      // happens six seconds after the hull comes apart whether or not anyone
      // has read the claim. The panel goes when the captain says it goes;
      // `goAshore` releases the berth behind it at the same moment.

      // What the Hall actually settled, and what the hold actually cost.
      session.on('claim', (payload) => {
        const settled = payload as ClaimState;
        setWrittenOff((was) => (was ? { ...was, settled } : was));
        playNotice('claim');
      });

      // A party coming aboard, either way round. The line itself is drawn by
      // the prompt; this is the other channel the feedback table asks for.
      session.on('scanned', (payload) => {
        const line = payload as { kind?: string };
        if (line.kind === 'boarded' || line.kind === 'boarded-by') playNotice('boarded');
      });

      session.on('written-off', (payload) => {
        const event = payload as {
          x: number;
          y: number;
          blueprint: string;
          id: string;
          callsign: string;
          killedBy: string;
        };

        // On the range a wreck is a lesson: the explosion below is all of
        // it, and the range's own line says she is handed back. The Hall's
        // panel came up out there as it does anywhere — "Underwriters' Hall
        // is reading the file", "a starter hull is being brought up" — and
        // sat waiting for a claim that was never coming, under a banner
        // saying that nothing out here is real. Nobody had seen it, because
        // until the hulls put up against a draught could hit one, nobody had
        // lost.
        if (event.id === session!.sessionId && liveRef.current.onRange !== true) {
          // Death has a designed state, not a blank screen. The figures come
          // from the Hall in a `claim` of its own a moment later; what is
          // known straight away is where it happened and who did it.
          const killer = session!.shipViews().find((v) => v.id === event.killedBy);
          setWrittenOff({ system: system.name, by: killer?.callsign ?? '' });
          writtenOffRef.current = true;
          // Hold the berth the respawn is about to put us on until the
          // captain has read what the loss cost, and take down whatever was
          // last refused: it is not what this moment is about.
          session!.lastRefusal = undefined;
          onLost();
        }
        const art = blueprints.get(event.blueprint);
        const size = art ? art.placements.length / 12 : 1;
        effects.explosion(event.x, event.y, 0, 0, size);
        combat?.play(size > 1.2 ? 'explosionLarge' : 'explosionSmall', event.x, event.y);
        // The hull is gone: a restrained shake, and never under reduced motion.
        scene!.camera.impact(event.id === session!.sessionId ? 1 : 0.35);
      });

      const loop = (): void => {
        if (disposed || !session || !scene || !app) return;
        const now = performance.now();
        const dtMs = Math.min(100, now - lastNow);
        lastNow = now;

        // 1. Advance the predictor and send exactly the inputs it asks for.
        // Both hands at once: whichever is asking for something wins.
        const padIntent = pad.sample();
        // The stick is a heading, so it is read against where the hull lies.
        const touchIntent = touch?.sample(session.predicted, session.shipProfile);
        const hands = mergeIntents(keyboard!.sample(), padIntent, touchIntent);
        /** Presses of one kind from every hand since the last frame. */
        const pressed = (edge: Edge): number =>
          presses(edge, keyboard!.edges, pad.edges, touch?.edges);
        // The berth's helm, when the captain has asked to be taken in. Any
        // touch of the captain's own helm takes it back; the guns stay theirs
        // throughout. A thumb on the stick is a touch of the helm even while
        // it asks for nothing, which is what a stick held along the bow does.
        if (
          helm
          && (hands.turn !== 0 || hands.thrust !== 0 || hands.brake || touch?.steering === true)
        ) {
          helm = undefined;
        }
        let intent = hands;
        if (helm) {
          const making = system.ports.find((port) => port.id === helm?.portId);
          if (!making) helm = undefined;
          else {
            const steer = arriveAt(
              session.predicted,
              making.x,
              making.y,
              session.shipProfile,
              making.radius + LANDING_RANGE * 0.6,
              LANDING_SPEED * 0.8,
            );
            intent = { ...hands, turn: steer.turn, thrust: steer.thrust, brake: steer.brake };
          }
        }
        // A jet puffs when the turn starts, not while it is held: the table
        // asks for a puff on the outboard side, and the sound itself limits
        // how often it will make one.
        if (intent.turn !== 0 && intent.turn !== lastTurn) hull?.thruster(intent.turn);
        lastTurn = intent.turn;
        scene.setHelm(intent.turn);
        const due = session.tick(now, intent);
        if (stepLog.length < 600) stepLog.push(due);

        // 2. Only then read positions: a read before the sends is a step stale.
        const views = session.shipViews();
        const selfId = session.sessionId;

        // Another captain arriving: a beacon at distance, once each. Only
        // for hulls carrying a callsign, which is what makes one a captain
        // rather than a patrol or a raider the room spawned.
        for (const view of views) {
          if (view.id === selfId || knownShips.has(view.id)) continue;
          knownShips.add(view.id);
          if (skyKnown && view.callsign !== '' && !view.hostile && !view.patrol) {
            playNotice('contact');
          }
        }
        skyKnown = true;

        frames.length = 0;
        contacts.length = 0;
        contacts.push({ x: 0, y: 0, kind: 'star', isSelf: false });
        for (const port of system.ports) {
          contacts.push({ x: port.x, y: port.y, kind: 'port', isSelf: false });
        }

        let self: ShipFrame | undefined;
        for (const view of views) {
          const isSelf = view.id === selfId;
          // Before anything asks what this hull is. A built hull's grid rides
          // on its own state, and the readouts below all resolve by id.
          blueprints.learn(view.blueprint, view.hull, view.callsign);
          const capacity = shieldCapacityOf(view.blueprint);
          const shipFrame: ShipFrame = {
            id: view.id,
            blueprint: view.blueprint,
            hull: view.hull,
            callsign: view.callsign,
            x: view.x,
            y: view.y,
            angle: view.angle,
            vx: view.vx,
            vy: view.vy,
            throttle: isSelf ? session.currentThrottle : remoteThrottle(view.vx, view.vy),
            isSelf,
            moduleHp: view.moduleHp,
            shieldFraction: capacity > 0 ? view.shield / capacity : 0,
            hostile: view.hostile,
            patrol: view.patrol,
            posted: view.posted,
            freighter: view.freighter,
            paint: view.paint,
            isTarget: view.isTarget,
            writtenOff: view.writtenOff,
            landingAt: view.landingAt,
            landing: view.landingProgress,
            spool: view.jumpProgress,
          };
          frames.push(shipFrame);
          contacts.push({
            x: view.x,
            y: view.y,
            kind: 'ship',
            isSelf,
            convoy: !isSelf && convoyRef.current.has(view.callsign),
          });
          if (isSelf) self = shipFrame;
        }

        // Travel is asked for in edges: the chart, and being taken alongside.
        if (pressed('chart') > 0) liveRef.current.onOpenChart();

        // The nearest berth within reach, which is what L lands at.
        //
        // There is none on the range. It stands off in the captain's own
        // system so that the sky is theirs, and deliberately twenty-odd
        // thousand units from any berth so that nothing out there can be
        // landed at; but the berths were still counted, so the glass hung
        // two bearings to them over the fight and L set the helm for one,
        // flying the draught under trial out of the trial.
        const berths = liveRef.current.onRange === true ? [] : system.ports;
        let nearestBerth: { id: string; name: string; distance: number } | undefined;
        if (self) {
          for (const port of berths) {
            const distance = Math.hypot(port.x - self.x, port.y - self.y) - port.radius;
            if (!nearestBerth || distance < nearestBerth.distance) {
              nearestBerth = { id: port.id, name: port.name, distance };
            }
          }
        }
        const ownSpeed = self ? Math.hypot(self.vx, self.vy) : 0;
        // What a berth will judge her approach by. The hull drawn here is the
        // prediction, which runs ahead of the server by the length of the
        // link; the berth judges by the server's own hull, which is this one
        // as it was a moment ago. While she is slowing that hull is still
        // the faster of the two, so an approach asked for on the prediction
        // alone was refused as too fast, the helm let go, and the captain
        // had to ask a second time for something they had been shown was
        // ready. The faster of the two is the one that has to be slow enough.
        const said = room.state.ships.get(selfId);
        const berthSpeed = Math.max(ownSpeed, said ? Math.hypot(said.vx, said.vy) : 0);
        if (pressed('land') > 0 && nearestBerth && self) {
          const canLandNow = nearestBerth.distance <= LANDING_RANGE && berthSpeed <= LANDING_SPEED;
          if (canLandNow) {
            helm = undefined;
            liveRef.current.onLand(nearestBerth.id);
          } else if (helm) {
            // Asked again on the way in: the next berth out, and round again.
            const order = system.ports
              .map((port) => ({
                id: port.id,
                distance: Math.hypot(port.x - self.x, port.y - self.y) - port.radius,
              }))
              .sort((a, b) => a.distance - b.distance);
            const at = order.findIndex((port) => port.id === helm?.portId);
            helm = { portId: order[(at + 1) % order.length]!.id, asked: false };
          } else {
            // Not in the roads yet, or too fast for them: make for the berth
            // and come alongside when she is there. L used to be refused
            // from anywhere outside the ring.
            helm = { portId: nearestBerth.id, asked: false };
          }
          // A thumb still on the stick when Berth was pressed is not a hand
          // taking the helm back the moment it is given: see `TouchInput.give`.
          if (helm) touch?.give();
        }
        // In the roads and slow enough: ask the berth, once.
        if (helm && !helm.asked && self) {
          const making = system.ports.find((port) => port.id === helm?.portId);
          if (
            making
            && Math.hypot(making.x - self.x, making.y - self.y) - making.radius <= LANDING_RANGE * 0.9
            && berthSpeed <= LANDING_SPEED * 0.95
          ) {
            helm.asked = true;
            helm.askedAt = now;
            liveRef.current.onLand(making.id);
          }
        }

        // The nearest hull alongside that cannot run, which is what B
        // boards. Closing speed rather than either hull's own: matching
        // speeds is the manoeuvre, and two hulls holding station together
        // at three hundred a second are stationary with respect to each
        // other, which is the only frame a party can cross in.
        let nearestPrize:
          | { id: string; name: string; distance: number; closing: number }
          | undefined;
        if (self) {
          for (const view of views) {
            if (view.id === selfId || !view.adrift || view.writtenOff) continue;
            const distance = Math.hypot(view.x - self.x, view.y - self.y);
            if (distance > BOARDING_RANGE) continue;
            if (!nearestPrize || distance < nearestPrize.distance) {
              nearestPrize = {
                id: view.id,
                name: view.callsign,
                distance,
                closing: Math.hypot(view.vx - self.vx, view.vy - self.vy),
              };
            }
          }
        }

        // B puts a party aboard whatever is drifting alongside. The server
        // checks all of it again; this is only which hull was meant.
        if (pressed('board') > 0 && nearestPrize) {
          session.board(nearestPrize.id);
        }

        // J means three things, in the order the captain would expect: stop
        // spooling, spool for the plotted course, or open the chart to plot one.
        if (pressed('jump') > 0) {
          const own = room.state.ships.get(selfId);
          if (own && own.jumpTo !== '') liveRef.current.onCancelJump();
          else if (!liveRef.current.onJump()) liveRef.current.onOpenChart();
        }

        // Cycling the mark is an edge, and the server decides whether it took.
        const cycles = pressed('cycleTarget');
        if (cycles > 0) {
          const options = session.targetableIds();
          if (options.length > 0) {
            const current = options.indexOf(session.currentTarget);
            const next = options[(current + cycles) % options.length]!;
            session.selectTarget(next);
          }
        }

        // A round appearing is a shot fired: the sound follows the state
        // rather than the input, so remote weapons sound like the player's.
        const roundViews = session.projectileViews();
        let firedThisFrame = 0;
        if (combat && self) {
          combat.setListener(self.x, self.y);
        }
        for (const round of roundViews) {
          if (knownRounds.has(round.id)) continue;
          knownRounds.add(round.id);
          if (round.isMine) firedThisFrame++;
          combat?.play(
            round.kind === 2 ? 'missile' : round.kind === 1 ? 'turret' : 'gun',
            round.x,
            round.y,
          );
        }
        // Forget rounds that are gone, so the set does not grow without bound.
        if (knownRounds.size > 512) {
          const live = new Set(roundViews.map((r) => r.id));
          for (const id of knownRounds) if (!live.has(id)) knownRounds.delete(id);
        }

        // Firing kicks the hull back: a restrained recoil, so a volley reads
        // as weight rather than a silent stream of rounds.
        if (firedThisFrame > 0 && scene) scene.camera.impact(Math.min(0.18, firedThisFrame * 0.09));

        const rounds: ProjectileFrame[] = roundViews.map((round) => ({
          id: round.id,
          x: round.x,
          y: round.y,
          angle: round.angle,
          kind: round.kind,
          isMine: round.isMine,
        }));

        // A new mark gets a quiet two-tone acknowledgement.
        const mark = session.currentTarget;
        if (mark !== lastMark) {
          lastMark = mark;
          if (mark && self) combat?.play('lock', self.x, self.y);
        }

        const canisterViews = session.canisterViews();
        const canisters: CanisterFrame[] = canisterViews.map((canister) => ({
          id: canister.id,
          x: canister.x,
          y: canister.y,
          inReach: canister.distance <= SCOOP_REACH,
        }));

        // Scoop anything within reach. The server checks the range again.
        for (const canister of canisterViews) {
          if (canister.distance <= SCOOP_REACH) session.scoop(canister.id);
        }

        // Beams are state rather than events: an entry is on the wire for as
        // long as a trigger is down, so the scene is handed the live set and
        // works out appearing, holding and disappearing from it.
        const beams: BeamFrame[] = [];
        room.state.beams.forEach((beam, key) => {
          beams.push({
            id: key,
            owner: beam.owner,
            mount: beam.mount,
            angle: beam.angle,
            length: beam.length,
            hitting: beam.hitting,
          });
        });

        // The belt. Rocks never move, but what is left in one does, and the
        // scene works out which of them a beam is landing on for itself.
        const rocks: RockFrame[] = [];
        room.state.asteroids.forEach((rock, id) => {
          rocks.push({
            id,
            x: rock.x,
            y: rock.y,
            radius: rock.radius,
            left: rock.left,
            whole: rock.whole,
            seed: rock.seed,
          });
        });

        // A beam is a state, so its sound is a voice that is kept rather
        // than a sound that is played: held while the entry is on the wire,
        // let go when it leaves.
        if (combat) {
          const sounding = new Set<string>();
          for (const beam of beams) {
            sounding.add(beam.id);
            const owner = frames.find((frame) => frame.id === beam.owner);
            if (!owner) continue;
            combat.holdBeam(beam.id, owner.x, owner.y, beam.hitting);
          }
          for (const key of heldBeams) {
            if (!sounding.has(key)) combat.releaseBeam(key);
          }
          heldBeams.clear();
          for (const key of sounding) heldBeams.add(key);
        }

        effects.update(dtMs);

        scene.resize(app.screen.width, app.screen.height);
        scene.update(
          frames,
          self,
          session.shipProfile.topSpeed,
          dtMs,
          rounds,
          canisters,
          beams,
          rocks,
        );
        // The sky is on the glass, with the hull in it: let the view open.
        open();

        engine?.setThrottle(session.currentThrottle);

        // 3. Instruments.
        if (self) {
          const predicted = session.predicted;
          const telemetry = session.telemetry;
          const readout = readoutRef.current;
          readout.speed = speedOf(predicted);
          // Under way, which is the first thing the clerk wants to see. A
          // hull drifting off a berth at walking pace does not count.
          if (readout.speed > 60) liveRef.current.onUnderWay?.();
          readout.heading = self.angle;
          readout.throttle = session.currentThrottle;
          readout.callsign = self.callsign;
          readout.draught = blueprints.get(self.blueprint)?.name ?? self.blueprint;
          readout.system = system.name;
          readout.contacts = Math.max(0, frames.length - 1);
          readout.rtt = telemetry.rtt;
          readout.linkOk = telemetry.status !== 'diverging';
          readout.shieldMax = shieldCapacityOf(self.blueprint);
          readout.integrity = integrityOf(self);
          // A state that takes over the screen keeps the smaller notices it
          // has made irrelevant off it, for as long as it is up.
          readout.refusal = writtenOffRef.current
            ? undefined
            : (liveRef.current.notice ?? session.lastRefusal);
          readout.refusalIsNews =
            liveRef.current.notice !== undefined && liveRef.current.noticeIsNews === true;
          // Either source saying something moves it, the same words included.
          readout.refusalCount = (liveRef.current.noticeCount ?? 0) + session.refusalCount;
          readout.propellant = liveRef.current.purse.propellant;
          readout.propellantCapacity = liveRef.current.purse.propellantCapacity;
          readout.marks = liveRef.current.purse.marks;
          readout.composition = liveRef.current.purse.composition;
          // Owing is not the same as posted: a composition entered for a
          // seizure is allowed time, and until it runs out no patrol will
          // answer for this hull. The flag is the hull's own, off the wire,
          // and the countdown is this machine's.
          readout.posted = self.posted;
          const settleBy = liveRef.current.purse.settleBy ?? 0;
          readout.settleIn =
            readout.composition > 0 && !self.posted && settleBy > 0
              ? Math.max(0, Math.ceil((settleBy - performance.now()) / 1000))
              : 0;
          // Still on the screen, coming apart. Everything the interface would
          // offer to do with it is refused from here on.
          readout.wreck = self.writtenOff;
          readout.hasBerths = berths.length > 0;
          readout.armed = armedOf(self.blueprint);

          // The hull's own synchronised state. The spool, the approach and the
          // shield all come from here rather than from the predicted mirror:
          // the client does not simulate any of them, and shield in particular
          // is not one of the fields the reconciler carries, so reading it off
          // the prediction gave NaN.
          const own = room.state.ships.get(selfId);
          readout.shield = own?.shield ?? 0;
          const spoolingTo = own?.jumpTo ?? '';
          if (spoolingTo !== '' && lastSpoolTo === '') hull?.startSpool();
          else if (spoolingTo === '' && lastSpoolTo !== '') {
            // Released if the hull is on its way, cancelled if it is still
            // here: the server clears `jumpTo` either way, and only one of
            // the two is a whump.
            hull?.endSpool((own?.jumpProgress ?? 0) <= 0 && lastSpoolProgress > 0.9);
          }
          lastSpoolTo = spoolingTo;
          lastSpoolProgress = own?.jumpProgress ?? 0;
          readout.spoolingTo = spoolingTo;
          readout.course = liveRef.current.courseName ?? '';
          readout.spoolProgress = own?.jumpProgress ?? 0;
          readout.landingProgress = own?.landingProgress ?? 0;

          // The two ways out of a sky, drawn: a lane taking hold and letting
          // go, and a berth closing in. Both are the server's progress; the
          // scene and the veil only make them something to watch.
          const spool = spoolingTo !== '' ? (own?.jumpProgress ?? 0) : 0;
          const approach = own?.landingProgress ?? 0;
          scene.setTravel(spool, approach);
          if (spool > 0) {
            // Word for the lane view, which opens after this one has gone.
            const bp = blueprints.get(self.blueprint);
            const chosen = (own?.paint ?? '').split(' ').filter((hex) => hex !== '');
            if (bp) {
              hullTaken({
                blueprint: bp,
                dress: { kind: 'captain', paint: chosen.length === 2 ? chosen : bp.paint },
                heading: self.angle,
              });
            }
          }
          drawVeil(veilRef.current, hostRef.current, spool, approach, self.angle, reducedMotion);
          // The berth's helm lets go once she is being taken alongside, and
          // if the berth would not have her.
          if (helm?.asked === true && approach <= 0 && now - (helm.askedAt ?? now) > HELM_ANSWER_MS) {
            helm = undefined;
          }
          const makingFor = helm ? system.ports.find((port) => port.id === helm?.portId) : undefined;
          readout.makingFor = makingFor
            ? {
                name: makingFor.name,
                distance: Math.max(0, Math.hypot(makingFor.x - self.x, makingFor.y - self.y) - makingFor.radius),
              }
            : undefined;
          readout.berth =
            nearestBerth && nearestBerth.distance <= LANDING_RANGE
              ? {
                  name: nearestBerth.name,
                  distance: nearestBerth.distance,
                  // The server refuses a fast approach, so the prompt says so
                  // rather than offering a landing that will be turned down.
                  tooFast: berthSpeed > LANDING_SPEED,
                  // Where a posted captain is turned away, L pays first.
                  settles: tuning.law.postedRefusedIn.includes(system.security)
                    ? liveRef.current.purse.composition
                    : 0,
                }
              : undefined;

          if (nearestPrize && !sawPrize.current) {
            sawPrize.current = true;
            setPrizeAlongside(true);
          }

          readout.prize = nearestPrize
            ? {
                name: nearestPrize.name,
                // The server refuses a fast pass, so the prompt says so
                // rather than offering a boarding that will be turned down.
                tooFast: nearestPrize.closing > BOARDING_SPEED,
              }
            : undefined;

          // The combat layer. A state rather than an event: it crossfades
          // over two seconds, so saying so every frame is what it is for.
          // A hostile in the same sky is the whole test — a fight is being
          // in one, not having been shot yet.
          if (music) {
            let threat = false;
            for (const frame of frames) {
              if (frame.isSelf || !frame.hostile) continue;
              // The art direction's figure, not a guess.
              if (Math.hypot(frame.x - self.x, frame.y - self.y) < COMBAT_MUSIC_RANGE) {
                threat = true;
                break;
              }
            }
            music.setFighting(threat);
          }

          // The mark's own state, which the spec asks the interface to show.
          const marked = frames.find((f) => f.isTarget);
          if (marked) {
            readout.target = {
              callsign: marked.callsign,
              range: Math.hypot(marked.x - self.x, marked.y - self.y),
              shield: marked.shieldFraction,
              integrity: integrityOf(marked),
              hostile: marked.hostile,
              patrol: marked.patrol,
              posted: marked.posted,
            };
          } else {
            readout.target = undefined;
          }

          const radar = radarRef.current;
          if (radar) drawRadar(radar, self.x, self.y, self.angle, contacts, system);

          // Which way everything worth steering for lies, when it is out of
          // sight: the berths, the mark, and anybody sailing with us.
          if (bearings) {
            const towards: Bearing[] = [];
            if (!readout.wreck) {
              for (const port of berths) {
                const distance = Math.max(0, Math.hypot(port.x - self.x, port.y - self.y) - port.radius);
                towards.push({
                  id: `berth:${port.id}`,
                  name: port.name,
                  x: port.x,
                  y: port.y,
                  distance,
                  radius: port.radius,
                  tone: port.id === nearestBerth?.id ? 'nearest' : 'berth',
                });
              }
              for (const other of frames) {
                if (other.isSelf || other.writtenOff) continue;
                const sailing = convoyRef.current.has(other.callsign);
                if (!other.isTarget && !sailing) continue;
                towards.push({
                  id: `hull:${other.id}`,
                  name: other.callsign,
                  x: other.x,
                  y: other.y,
                  distance: Math.hypot(other.x - self.x, other.y - self.y),
                  tone: other.isTarget ? (other.hostile ? 'hostile' : 'mark') : 'convoy',
                });
              }
            }
            const glass = scene.glass;
            bearings.update(
              towards,
              glassIsSmall(glass.width, glass.height) ? { ...glass, ring: SMALL_GLASS_RING } : glass,
            );
          }
        }

        frame = requestAnimationFrame(loop);
      };

      frame = requestAnimationFrame(loop);

      // Diagnostics, opt-in by URL so a production build still carries them
      // but nothing is exposed unless asked for.
      if (new URLSearchParams(window.location.search).has('debug')) {
        (window as unknown as { marqueDebug?: unknown }).marqueDebug = {
          telemetry: () => session?.telemetry,
          readout: () => ({ ...readoutRef.current }),
          steps: () => stepLog.slice(),
          ships: () =>
            frames.map((f) => ({ id: f.id, x: f.x, y: f.y, isSelf: f.isSelf })),
          combat: () => ({
            rounds: session!.projectileViews().length,
            canisters: session!.canisterViews().length,
            target: session!.currentTarget,
            shield: room.state.ships.get(session!.sessionId)?.shield ?? 0,
            fx: effects.activeCount,
          }),
          // Authoritative schema values beside the predicted mirror, plus the
          // profile each side derived, for diagnosing divergence.
          compare: () => {
            const authoritative = room.state.ships.get(session!.sessionId);
            const predicted = session!.predicted;
            return {
              profile: { ...session!.shipProfile },
              authoritative: authoritative
                ? {
                    x: authoritative.x, y: authoritative.y,
                    vx: authoritative.vx, vy: authoritative.vy,
                    angle: authoritative.angle, angVel: authoritative.angVel,
                    blueprint: authoritative.blueprint,
                  }
                : null,
              predicted: {
                x: predicted.x, y: predicted.y,
                vx: predicted.vx, vy: predicted.vy,
                angle: predicted.angle, angVel: predicted.angVel,
              },
            };
          },
        };
      }
    };

    void start().catch((error: unknown) => {
      if (disposed) return;
      // Whatever went wrong is said on the glass, so the glass is uncovered.
      open();
      setFailure(error instanceof Error ? error.message : String(error));
    });

    return () => {
      disposed = true;
      clearTimeout(openAnyway);
      cancelAnimationFrame(frame);
      keyboard?.destroy();
      stopLettingGo();
      stopWatchingGraphics();
      stopWaitingForAudio();
      engine?.stop();
      // A held voice outlives the frame loop that was feeding it, so a view
      // that goes away while a beam is down would leave a hum behind.
      combat?.releaseAll();
      // The hull's sounds are the session's; only a running spool is this
      // view's, and it is let go rather than left rising.
      hull?.endSpool(false);
      // The music is the session's too, and the bed belongs to the region
      // rather than to the sky: it plays on while the captain is alongside,
      // and the next flight view hands it whatever region it arrived in.
      // Only the fight goes away with the view.
      music?.setFighting(false);
      // The mix is the session's, not this view's: closing it here would
      // silence every screen a captain walks to next.
      scene?.destroy();
      bearings?.destroy();
      session?.destroy();
      app?.destroy(true, { children: true });
    };
  }, [room]);

  return (
    <div className="flight">
      <div ref={hostRef} className="flight__canvas" />
      <div ref={bearingsRef} className="bearings" aria-hidden="true" />
      {writtenOff && (
        <WrittenOffPanel
          event={writtenOff}
          onGoAshore={() => {
            setWrittenOff(undefined);
            writtenOffRef.current = false;
            onGoAshore();
          }}
        />
      )}
      <Hint which="boarding" ready={prizeAlongside && writtenOff === undefined} />
      {failure === undefined ? (
        <Hud
          readout={readoutRef}
          radarRef={radarRef}
          prompts={prompts}
          touch={covered ? undefined : touch}
        />
      ) : (
        <div className="flight__failure panel">
          <h2>The flight view did not start</h2>
          <p>{failure}</p>
        </div>
      )}
      {touch && (
        // Only ever seen on a phone held upright; the stylesheet decides.
        <div className="flight__turn" role="status">
          <div className="flight__turn-panel panel">
            <h2>Turn it on its side</h2>
            <p>
              The helm needs the long edge of the screen. She keeps whatever way she has on
              until you do.
            </p>
            <p className="micro">
              If the picture does not turn with it, the device&rsquo;s rotation lock is on.
            </p>
          </div>
        </div>
      )}
      {/*
        Over the instruments as well as the sky: a lane takes the whole
        glass, and the view that follows it has no instruments on it.
      */}
      <div ref={veilRef} className="flight__veil" aria-hidden="true" />
      <div
        ref={entryRef}
        className={`flight__entry flight__entry--${opening} flight__entry--held`}
        aria-hidden="true"
      />
    </div>
  );
}

/**
 * The longest the opening is held shut waiting for the sky, in milliseconds.
 * Several times what a slow machine needs to bake a system's worlds, and
 * short enough that a view which is never going to draw one says so.
 */
const ENTRY_HELD_MS = 6000;

/**
 * The kinds of event a browser may take for the gesture that lets audio
 * start. Between them they cover a key, a mouse and a finger in every
 * browser the game runs in.
 */
const AUDIO_GESTURES = ['keydown', 'pointerdown', 'pointerup', 'touchend', 'click'] as const;

/** The most device pixels to the CSS pixel the sky is drawn at under the on-screen helm. */
const MOST_PIXELS_ON_TOUCH = 2;

/** The share of a spool after which the lane lets go: the stretch and the whiteout. */
const RELEASE_FROM = 0.9;
/** The share of an approach after which the iris starts to close. */
const IRIS_FROM = 0.3;

/**
 * Draw the veil over the sky for this frame.
 *
 * Leaving by a lane: over the last tenth of the spool the scene is drawn out
 * along the way the hull points and goes to white, which is where the lane
 * view picks it up. Coming alongside: an iris closes on the hull as the
 * approach runs out, and the berth opens in its place. Under reduced motion
 * neither the stretch nor the iris moves; each is a plain fade.
 *
 * Written straight to the elements rather than through React: it changes
 * every frame, and the frame loop is not a render.
 */
function drawVeil(
  veil: HTMLDivElement | null,
  host: HTMLDivElement | null,
  spool: number,
  approach: number,
  heading: number,
  reducedMotion: boolean,
): void {
  if (!veil || !host) return;
  const smooth = (t: number): number => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };

  const release = smooth((spool - RELEASE_FROM) / (1 - RELEASE_FROM));
  if (release > 0) {
    veil.style.background = 'var(--text-primary)';
    veil.style.opacity = String(release);
    host.style.transform = reducedMotion
      ? ''
      : `rotate(${heading}rad) scale(${1 + 2.2 * release * release}, ${1 - 0.3 * release}) rotate(${-heading}rad)`;
    return;
  }
  if (host.style.transform !== '') host.style.transform = '';

  const closing = smooth((approach - IRIS_FROM) / (1 - IRIS_FROM));
  if (closing > 0) {
    if (reducedMotion) {
      veil.style.background = 'var(--void)';
      veil.style.opacity = String(closing);
    } else {
      const reach = Math.hypot(veil.clientWidth, veil.clientHeight) / 2;
      const radius = (1 - closing) * reach;
      veil.style.background = `radial-gradient(circle at 50% 50%, transparent ${radius}px, var(--void) ${radius + 70}px)`;
      veil.style.opacity = '1';
    }
    return;
  }
  if (veil.style.opacity !== '0') veil.style.opacity = '0';
}

/**
 * How long the berth has to answer once the helm has asked it, in
 * milliseconds. A berth that will not have the hull says so at once; past
 * this the helm is the captain's again, with the refusal on the notice line.
 */
const HELM_ANSWER_MS = 1500;

/** How close the hull must be to scoop, matching the server's own check. */
const SCOOP_REACH = 85;

/**
 * How near a hostile has to be for the combat layer to come in.
 *
 * `docs/ART_DIRECTION.md`, section 6: within 2500 units.
 */
const COMBAT_MUSIC_RANGE = 2500;

/**
 * A remote hull's throttle is not synchronised, so it is inferred from motion.
 * It only drives the plume, and a plume that is slightly wrong is far better
 * than a field on the wire for every ship every tick.
 */
function remoteThrottle(vx: number, vy: number): number {
  const speed = Math.hypot(vx, vy);
  return speed > 8 ? Math.min(1, speed / 220) : 0;
}

interface WrittenOff {
  readonly system: string;
  readonly by: string;
  /** What the Hall settled, once it has said. */
  readonly settled?: ClaimState;
}

/**
 * Written off.
 *
 * Marks, draughts, shares and parked hulls survive it; this hull and its cargo
 * do not. The Hall settles half what the hull's fittings cost, part of the
 * cargo drops where the hull came apart, and the captain wakes at the last
 * berth they landed at.
 */
function WrittenOffPanel({
  event,
  onGoAshore,
}: {
  readonly event: WrittenOff;
  readonly onGoAshore: () => void;
}): React.JSX.Element {
  const settled = event.settled;

  return (
    <div className="flight__written-off" role="status">
      <div className="flight__written-off-panel panel">
        <h2>Written off at {event.system}</h2>
        {settled ? (
          <p>
            {settled.claim > 0 ? (
              <>
                Underwriters&apos; Hall has settled your claim for{' '}
                <span className="data">{settled.claim.toLocaleString()}</span> marks and wishes
                you a more careful year.
              </>
            ) : (
              <>
                There was no cover on {settled.hull === '' ? 'that hull' : settled.hull}, and so
                there is nothing to settle.
              </>
            )}
            {event.by && <> The loss is recorded against {event.by}.</>}
          </p>
        ) : (
          <p>
            Underwriters&apos; Hall is reading the file.
            {event.by && <> The loss is recorded against {event.by}.</>}
          </p>
        )}
        {settled && (settled.lost > 0 || settled.spilled > 0) && (
          <p className="micro">
            <span className="data">{settled.lost.toLocaleString()}</span> units went with her
            {settled.spilled > 0 && (
              <>
                ; <span className="data">{settled.spilled.toLocaleString()}</span> are adrift in
                canisters for whoever gets there first
              </>
            )}
            .
          </p>
        )}
        <p className="micro">
          {settled && settled.stillOwned > 0
            ? 'You are being set down at the last berth you put in at.'
            : 'A starter hull is being brought up at the last berth you put in at.'}
        </p>
        <button
          type="button"
          className="button button--primary flight__written-off-ashore"
          onClick={onGoAshore}
          autoFocus
        >
          Go ashore
        </button>
      </div>
    </div>
  );
}
