/**
 * The flight scene.
 *
 * Owns the Pixi display list: the backdrop, the system star, its ports, a
 * sprite per ship with its engine plume, and the beams held off their mounts.
 * Reads positions through one idiom —
 * `predict.value(instance, field)` — which covers the local hull, which is
 * actively reconciled, and remote hulls, which are interpolated.
 */

import { Container, Graphics, Sprite, type Renderer } from 'pixi.js';
import {
  LANDING_RANGE,
  PROJECTILE_KIND,
  Rng,
  clamp,
  mountsOf,
  placeAll,
  type Blueprint,
  type ModuleDef,
  type Mount,
  type SystemDef,
} from '@marque/shared';

import { createBackdrop, type Backdrop } from './backdrop.ts';
import { Camera, PX_PER_UNIT, glassFit } from './camera.ts';
import {
  approachLevel,
  beamRipple,
  beamSegment,
  easeEmphasis,
  easeExit,
  motion,
  type BeamFrame,
} from './beams.ts';
import { mix, palette } from './palette.ts';
import { starTexture } from './planet.ts';
import { rockShape, rockWear } from './rock.ts';
import { hullBakery, type Bakery } from './hull/bakery.ts';
import {
  freighterAllegiance,
  hullArtOf,
  lookOf,
  sceneLightOf,
  type Allegiance,
  type HullArt,
} from './hull/hullArt.ts';
import { createLitHull, type LitHull, type SceneLight } from './hull/litHull.ts';
import type { Effects } from './effects.ts';
import { fxAtlas } from './fx/atlas.ts';
import type { HullBook } from './hulls.ts';
import { bakeRock, type BakedRock } from './world/rockArt.ts';
import { bakeWorld, worldLook, type BakedWorld } from './world/world.ts';

export type { BeamFrame } from './beams.ts';

/** A round in flight, reckoned forward from its spawn. */
export interface ProjectileFrame {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly kind: number;
  readonly isMine: boolean;
}

/** Spilled cargo drifting in space. */
export interface CanisterFrame {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly inReach: boolean;
}

/** A rock in a belt, as the wire gives it. */
export interface RockFrame {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly left: number;
  readonly whole: number;
  readonly seed: number;
}

/** What the scene needs to know about one ship this frame. */
export interface ShipFrame {
  readonly id: string;
  readonly blueprint: string;
  /** A built hull's grid, as a share code; empty for a catalogue draught. */
  readonly hull: string;
  readonly callsign: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  /** Velocity, for the camera's look-ahead and zoom. */
  readonly vx: number;
  readonly vy: number;
  /** 0..1, drives the plume. */
  readonly throttle: number;
  readonly isSelf: boolean;
  /** Hit points per module, so damage draws on the module that took it. */
  readonly moduleHp: readonly number[];
  /** Current shields as a fraction of capacity, for the bubble. */
  readonly shieldFraction: number;
  readonly hostile: boolean;
  /** A patrol of the Prize Court. */
  readonly patrol: boolean;
  /** Posted by the Prize Court. */
  readonly posted: boolean;
  /** A company freighter, which flies its berth's charter livery. */
  readonly freighter: boolean;
  /** A captain's two colours as "#rrggbb #rrggbb", or empty for the draught's own. */
  readonly paint: string;
  readonly isTarget: boolean;
  readonly writtenOff: boolean;
  /** The berth taking it alongside, and how far along that is, 0..1. */
  readonly landingAt: string;
  readonly landing: number;
  /** How far a spool for a lane has run, 0..1. */
  readonly spool: number;
}

/**
 * What the scene remembers about a hull from one frame to the next that the
 * wire does not say: when it was first seen and where, so a hull that came up
 * off a berth is drawn coming up, and where it was last, so one a lane has
 * taken leaves a mark where it went.
 */
interface Sighting {
  readonly atMs: number;
  /** The berth it lifted from, while it is still on its way up. */
  liftFrom: { readonly x: number; readonly y: number } | undefined;
  x: number;
  y: number;
  angle: number;
  spool: number;
  /** How a hull on its way down or up is drawn this frame. */
  scale: number;
  alpha: number;
}

/** One nozzle's flame: an envelope, a hot core inside it, and the glow at the throat. */
interface Flame {
  readonly outer: Sprite;
  readonly core: Sprite;
  readonly glow: Sprite;
  /** Where its flutter is in its cycle, so two nozzles do not beat together. */
  readonly phase: number;
}

/** What damage has left on one module: soot, and an ember once it is dead. */
interface Scar {
  readonly scorch: Sprite;
  ember: Sprite | undefined;
}

interface ShipNode {
  readonly root: Container;
  readonly plume: Container;
  readonly flames: readonly Flame[];
  /** Scars by module index, made as modules are hurt. */
  readonly scars: Map<number, Scar>;
  /** The shield, drawn in the world's frame so it does not turn with the hull. */
  readonly aura: Container;
  readonly shieldArc: Sprite;
  readonly shieldShell: Sprite;
  /** 1 when the shield has just been struck, falling to 0. */
  shieldFlash: number;
  readonly art: HullArt;
  readonly lit: LitHull;
  /** Intact hit points per module, so damage can be drawn as a fraction. */
  readonly maxHp: readonly number[];
  lastThrottle: number;
}

/**
 * A beam's animation state, which the wire does not carry.
 *
 * The entry on the wire is only there while the trigger is down, so the rise
 * and fall have to be kept here, along with the last geometry the wire gave:
 * a beam that has just been let go has to have somewhere to fall from.
 */
interface BeamNode {
  /** 0..1, advanced linearly and eased when it is drawn. */
  level: number;
  /** True when the entry was still on the wire this frame. */
  holding: boolean;
  readonly owner: string;
  readonly mount: number;
  angle: number;
  length: number;
  hitting: boolean;
}

/**
 * The soft surround of a beam, as passes of width and alpha.
 *
 * An additive stroke has no falloff of its own, so the edge is three passes
 * narrowing toward the core — the same trick the plume's throat uses, and the
 * bloom the art direction allows a weapon. Drawn rather than filtered: a blur
 * pass per beam would cost a render target in a scene budgeted for a screen
 * full of hulls.
 */
const BEAM_SURROUND = [
  { width: 8, alpha: 0.06 },
  { width: 4.5, alpha: 0.11 },
  { width: 2.6, alpha: 0.28 },
] as const;

/** Core width in pixels at full level, before heft and the ripple. */
const BEAM_CORE_PX = 1.9;

/**
 * Damage a beam deals per second at the reference weight.
 *
 * A lance built as a weapon and a yard's plate cutter on a mount are both
 * beams, and a captain should be able to see which one is on them. The number
 * is only a divisor for the drawn width — what the beam actually does is the
 * server's, out of the module data.
 */
const BEAM_REFERENCE_DAMAGE = 40;

/**
 * Segments the core is drawn in.
 *
 * Enough for the wander to read along a beam that crosses the screen, few
 * enough that a hull holding two of them costs about what one missile's trail
 * costs.
 */
const BEAM_SEGMENTS = 12;

/** How far out a hull's shield stands, as a share of its longest side. */
const SHIELD_REACH = 0.62;
/** How long a struck shield flares for. */
const SHIELD_FLASH_MS = 260;
/**
 * The crescent in the atlas, measured: the radius of the circle it is part
 * of in its own pixels, and where that circle's centre lies as a fraction of
 * the sprite's width — off its left edge, so negative.
 */
const ARC_RADIUS_PX = 70.4;
const ARC_CENTRE = -0.275;
/** The atlas ring's own radius, in its pixels. */
const RING_RADIUS_PX = 55;
/** How fast space runs past at the top of a spool, in pixels a second, for the motes. */
const WARP_STREAK = 9000;
/** Jets a second from each thruster while the helm is over. */
const JET_RATE = 34;
/** Dashes in a berth's roads. */
const ROADS_DASHES = 96;
/** How much smaller a hull is drawn when it is down on a berth's world. */
const DESCENT_SHRINK = 0.52;
/** Milliseconds a hull takes to come up off a berth. */
const LIFT_MS = 900;
/** A view's first moments, in which every hull in the sky is new to it. */
const SETTLE_MS = 600;
/** A hull that vanishes with its spool this far run was taken by its lane. */
const LANE_TOOK_FROM = 0.85;

/** How near a hull a round has to appear to be taken as that hull's, in world units. */
const MUZZLE_REACH = 90;
/** Motes of dust a second off a rock under a rig. */
const CUT_DUST_RATE = 26;
/** Puffs a second from each dead module. */
const VENT_RATE = 2.2;

/** Rocks baked in any one frame: a belt's worth arrives over a few. */
const ROCK_BAKES_PER_FRAME = 3;

/** How far the grid overlay's outlines sit inside each module, in world units. */
const GRID_INSET = 0.5;
/** The grid overlay's line, in screen pixels at any zoom. */
const GRID_LINE_PX = 0.75;

export class Scene {
  readonly root = new Container();
  readonly camera: Camera;

  private readonly worldLayer = new Container();
  private readonly shipLayer = new Container();
  /** A sprite to a rock, each baked once; and the marks drawn over them. */
  private readonly rockLayer = new Container();
  private readonly rockMarks = new Graphics();
  private readonly rockNodes = new Map<string, { sprite: Sprite; baked: BakedRock }>();
  /** One Graphics for every round, canister and overlay: far fewer draw calls. */
  /** Where this frame's beams land, in world units, for the rocks under them. */
  private readonly beamHits: { x: number; y: number }[] = [];
  private readonly roundLayer = new Graphics();
  /** Sprites for rounds' heads and for canisters, reused frame to frame. */
  private readonly glintLayer = new Container();
  private readonly glints: Sprite[] = [];
  private readonly canisterLayer = new Container();
  private readonly canisterSprites: Sprite[] = [];
  /** Rounds already seen, so a new one can flash at its muzzle once. */
  private readonly roundsSeen = new Set<string>();
  /** Shields, above hulls: flares that ride with a hull but do not turn with it. */
  private readonly auraLayer = new Container();
  private effects: Effects | undefined;
  /** How far the captain's own hull is through a jump's spool and a berth's approach, 0..1. */
  private spool = 0;
  private approach = 0;
  private readonly sightings = new Map<string, Sighting>();
  private launched = false;
  /** Which way the captain's own helm is over, for the jets. */
  private helm: -1 | 0 | 1 = 0;
  /** A jet is owed when this passes one, so the rate does not ride the frame rate. */
  private jetDue = 0;
  /** For what is only ever looked at: when a leak puffs, which way dust flies. */
  private readonly fxRng = new Rng('scene:fx');
  /** Beams draw over hulls and rounds, under the brackets and readouts. */
  private readonly beamLayer = new Graphics();
  private readonly overlayLayer = new Graphics();
  private readonly backdrop: Backdrop;
  /** Advances with real time, so plume turbulence runs at a fixed rate. */
  private elapsedMs = 0;

  private readonly ships = new Map<string, ShipNode>();
  /** The system's worlds, baked for this renderer and let go with the scene. */
  private readonly worlds: BakedWorld[] = [];
  /** Baked hulls on this renderer, one per draught, shared by every hull flying it. */
  private readonly hullArt = new Map<string, HullArt>();
  private readonly bakery: Bakery;
  /** The star's light on the hulls: its tint, the fill in shadow, the region's rim. */
  private readonly light: SceneLight;
  /** Beams that are up or still fading, keyed by their wire key. */
  private readonly beamNodes = new Map<string, BeamNode>();
  /** Mounts per draught, resolved once: a flying hull's grid cannot change. */
  private readonly mountBooks = new Map<string, readonly Mount[]>();
  /** Reused index from hull id to this frame's pose, so beams cost no scan. */
  private readonly poses = new Map<string, ShipFrame>();

  /**
   * World objects with their radius, for culling. A star or a port off the
   * side of the screen still costs fill if it is submitted, and the star's
   * corona is larger than the viewport.
   */
  private readonly cullable: { node: Container; x: number; y: number; radius: number }[] = [];
  /** Each berth's roads, which light when the captain's hull is inside them. */
  private readonly roads: { node: Graphics; x: number; y: number; reach: number }[] = [];

  private width = 1;
  private height = 1;
  /** How large the world is drawn for a glass this size; see `glassFit`. */
  private fit = 1;

  constructor(
    private readonly renderer: Renderer,
    private readonly system: SystemDef,
    private readonly blueprints: HullBook,
    private readonly modules: ReadonlyMap<string, ModuleDef>,
    private readonly reducedMotion: boolean,
  ) {
    this.camera = new Camera(reducedMotion);
    this.bakery = hullBakery(modules);
    this.light = sceneLightOf(system);
    // The draughts the game ships with fly in every system: have them out of
    // the oven before the first one jumps in.
    this.bakery.prepare(blueprints.catalogueDraughts());

    this.backdrop = createBackdrop(renderer, system.region, system.id, reducedMotion);
    this.root.addChild(this.backdrop.view);
    this.root.addChild(this.worldLayer);

    this.buildSystem();
    // Rocks are furniture: under the hulls, over the backdrop, and not
    // additive — a rock is a thing in the way, not a thing giving off light.
    this.worldLayer.addChild(
      this.rockLayer,
      this.rockMarks,
      this.canisterLayer,
      this.shipLayer,
      this.auraLayer,
      this.roundLayer,
      this.glintLayer,
      this.beamLayer,
      this.overlayLayer,
    );
    this.roundLayer.blendMode = 'add';
    this.beamLayer.blendMode = 'add';
  }

  /**
   * Take the effects: their layer goes into world space above hulls and
   * rounds, and the scene keeps hold of them for what only it can see happen
   * — a round leaving a muzzle, a dead module leaking, a rig throwing dust.
   */
  useEffects(effects: Effects): void {
    this.effects = effects;
    this.worldLayer.addChild(effects.view);
  }

  /**
   * Where the captain's own hull is in a jump's spool and in a berth's
   * approach, each 0..1. Both are the server's; the scene only draws them:
   * the lane closing on the hull, and the camera leaning in.
   */
  setTravel(spool: number, approach: number): void {
    this.spool = clamp(spool, 0, 1);
    this.approach = clamp(approach, 0, 1);
  }

  /**
   * A hull's shield has been struck from a point in the world: flare the
   * stretch of it that faces that way.
   */
  shieldStruck(id: string, x: number, y: number): void {
    const node = this.ships.get(id);
    if (!node) return;
    const at = node.root.position;
    node.shieldFlash = 1;
    node.shieldArc.rotation = Math.atan2(y * PX_PER_UNIT - at.y, x * PX_PER_UNIT - at.x);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.fit = glassFit(width, height);
  }

  /** The star sits at the system's origin and lights everything from there. */
  private buildSystem(): void {
    const star = new Sprite(
      starTexture({
        diameterPx: this.system.star.radius * 2 * PX_PER_UNIT,
        colour: this.system.star.colour,
        coronaColour: this.system.star.coronaColour,
      }),
    );
    star.anchor.set(0.5);
    star.position.set(0, 0);
    star.blendMode = 'add';
    this.worldLayer.addChild(star);
    this.cullable.push({
      node: star,
      x: 0,
      y: 0,
      radius: this.system.star.radius * 1.5,
    });

    // Each berth's world, drawn once: lit from the star, which is at the
    // origin, at the size it will be seen at on this display.
    const density = this.renderer.resolution || 1;
    const plain = typeof document !== 'undefined' && document.documentElement.dataset.quality === 'plain';
    for (const port of this.system.ports) {
      const look = worldLook(`${this.system.id}:${port.id}`, port.world, port.surfaceColour, port.accentColour);
      const baked = bakeWorld(
        this.renderer,
        look,
        { angle: Math.atan2(-port.y, -port.x), lift: 0.5, colour: this.light.sun },
        port.radius * PX_PER_UNIT * density * (plain ? 0.5 : 1),
      );
      this.worlds.push(baked);
      const sprite = new Sprite(baked.texture);
      sprite.anchor.set(0.5);
      sprite.scale.set((port.radius * PX_PER_UNIT) / baked.radiusPx);
      sprite.position.set(port.x * PX_PER_UNIT, port.y * PX_PER_UNIT);
      this.worldLayer.addChild(sprite);
      this.cullable.push({ node: sprite, x: port.x, y: port.y, radius: port.radius * look.extent });

      // The roads: the ring a hull has to be inside to be taken alongside. A
      // hairline of dashes round the world, there to be flown into rather
      // than looked at, and the thing the ticket means by "inside the ring".
      const reach = (port.radius + LANDING_RANGE) * PX_PER_UNIT;
      const roads = new Graphics();
      const step = (Math.PI * 2) / ROADS_DASHES;
      for (let i = 0; i < ROADS_DASHES; i++) {
        const from = i * step;
        roads.moveTo(Math.cos(from) * reach, Math.sin(from) * reach).arc(0, 0, reach, from, from + step * 0.45);
      }
      roads.stroke({ width: 1, color: 0xffffff, alpha: 1 });
      roads.position.set(port.x * PX_PER_UNIT, port.y * PX_PER_UNIT);
      this.worldLayer.addChild(roads);
      this.roads.push({ node: roads, x: port.x, y: port.y, reach: port.radius + LANDING_RANGE });
      this.cullable.push({ node: roads, x: port.x, y: port.y, radius: port.radius + LANDING_RANGE });
    }
  }

  /**
   * A draught's baked hull on this renderer, or undefined while the bakery
   * still has it in the oven: the hull is drawn from the frame it is ready.
   */
  private hullArtFor(blueprint: Blueprint): HullArt | undefined {
    const cached = this.hullArt.get(blueprint.id);
    if (cached) return cached;
    const bake = this.bakery.get(blueprint);
    if (!bake) return undefined;
    const art = hullArtOf(bake, blueprint, this.modules);
    this.hullArt.set(blueprint.id, art);
    return art;
  }

  /**
   * Who a hull flies for, as far as its paint goes. A patrol is the Prize
   * Court's; any other hostile is Unlettered; a freighter is its berth's
   * charter's; everyone else is a captain in their own colours.
   */
  private allegianceOf(frame: ShipFrame, blueprint: Blueprint): Allegiance {
    if (frame.patrol) return { kind: 'court' };
    if (frame.hostile) return { kind: 'unlettered' };
    if (frame.freighter) return freighterAllegiance(this.system, frame.id);
    const chosen = frame.paint.split(' ').filter((hex) => hex !== '');
    return { kind: 'captain', paint: chosen.length === 2 ? chosen : blueprint.paint };
  }

  private nodeFor(frame: ShipFrame): ShipNode | undefined {
    const existing = this.ships.get(frame.id);
    if (existing) return existing;

    const blueprint = this.blueprints.get(frame.blueprint);
    if (!blueprint) return undefined;

    const art = this.hullArtFor(blueprint);
    if (!art) return undefined;

    const atlas = fxAtlas();
    const p = palette();
    const root = new Container();
    const plume = new Container();
    const lit = createLitHull(art.material, art.anchor, this.light);
    lit.look(lookOf(this.allegianceOf(frame, blueprint)));
    lit.mesh.scale.set(PX_PER_UNIT / art.texturePxPerUnit);

    // A flame to a nozzle, pointing aft: an envelope, a hot core inside it,
    // and the glow at the throat that never quite goes out.
    const flames: Flame[] = art.nozzles.map((nozzle, index) => {
      const make = (texture: typeof atlas.flame, tint: number): Sprite => {
        const sprite = new Sprite(texture);
        sprite.blendMode = 'add';
        sprite.tint = tint;
        sprite.position.set(nozzle.x * PX_PER_UNIT, nozzle.y * PX_PER_UNIT);
        return sprite;
      };
      const outer = make(atlas.flame, p.amber);
      const core = make(atlas.flame, mix(p.amberBright, 0xffffff, 0.45));
      for (const sprite of [outer, core]) {
        sprite.anchor.set(0, 0.5);
        sprite.rotation = Math.PI;
      }
      const glow = make(atlas.glow, p.amberBright);
      glow.anchor.set(0.5);
      plume.addChild(outer, core, glow);
      return { outer, core, glow, phase: index * 1.7 + nozzle.y };
    });

    // The plume sits under the hull so the nozzle overlaps it.
    root.addChild(plume, lit.mesh);
    this.shipLayer.addChild(root);

    // The shield: nothing while it is merely up, a flare where it is struck.
    const radius = Math.max(art.lengthUnits, art.widthUnits) * SHIELD_REACH * PX_PER_UNIT;
    const aura = new Container();
    const shieldArc = new Sprite(atlas.arc);
    shieldArc.blendMode = 'add';
    shieldArc.tint = p.shield;
    // The crescent is part of a circle whose centre lies off the sprite's
    // left edge; anchored there, it turns about the hull's own centre.
    shieldArc.anchor.set(ARC_CENTRE, 0.5);
    shieldArc.scale.set(radius / ARC_RADIUS_PX);
    const shieldShell = new Sprite(atlas.ring);
    shieldShell.blendMode = 'add';
    shieldShell.tint = p.shield;
    shieldShell.anchor.set(0.5);
    shieldShell.scale.set(radius / RING_RADIUS_PX);
    aura.addChild(shieldShell, shieldArc);
    aura.visible = false;
    this.auraLayer.addChild(aura);

    const maxHp = blueprint.placements.map((placement) => this.modules.get(placement.moduleId)?.hitPoints ?? 1);

    const node: ShipNode = {
      root,
      plume,
      flames,
      scars: new Map(),
      aura,
      shieldArc,
      shieldShell,
      shieldFlash: 0,
      art,
      lit,
      maxHp,
      lastThrottle: 0,
    };
    this.ships.set(frame.id, node);
    return node;
  }

  /** Update every ship, then the camera, then the backdrop. */
  update(
    frames: readonly ShipFrame[],
    self: ShipFrame | undefined,
    topSpeed: number,
    dtMs: number,
    rounds: readonly ProjectileFrame[] = [],
    canisters: readonly CanisterFrame[] = [],
    beams: readonly BeamFrame[] = [],
    rocks: readonly RockFrame[] = [],
  ): void {
    this.elapsedMs += dtMs;
    const seen = new Set<string>();

    // Where each hull is drawn, which for one going down to a berth or
    // coming up off it is not where it is. Everything below draws from these.
    const truly = frames;
    const trulySelf = self;
    frames = truly.map((frame) => this.staged(frame));
    self = trulySelf ? frames[truly.indexOf(trulySelf)] : undefined;
    this.forget(truly);

    for (const frame of frames) {
      const node = this.nodeFor(frame);
      if (!node) continue;
      seen.add(frame.id);

      const sighting = this.sightings.get(frame.id);
      node.root.position.set(frame.x * PX_PER_UNIT, frame.y * PX_PER_UNIT);
      node.root.scale.set(sighting?.scale ?? 1);
      node.root.alpha = sighting?.alpha ?? 1;
      node.root.rotation = frame.angle;
      // The star is at the origin: light each hull from where it actually
      // lies, in the hull's own frame, so the highlight stays put as it turns.
      node.lit.light(Math.atan2(-frame.y, -frame.x), frame.angle);
      node.lit.wreck(frame.writtenOff ? 1 : 0);
      this.drawPlume(node, frame.writtenOff ? 0 : frame.throttle, dtMs, frame.writtenOff);
      if (frame.isSelf && !frame.writtenOff) this.drawJets(node, frame, dtMs);
      this.drawShield(node, dtMs);
    }

    for (const [id, node] of this.ships) {
      if (seen.has(id)) continue;
      node.lit.destroy();
      node.aura.destroy({ children: true });
      node.root.destroy({ children: true });
      this.ships.delete(id);
    }

    // Beams before rocks, though rocks are under them: a rock being cut is
    // drawn differently, and only the beams know where they land. The layers
    // are separate objects, so what is drawn first is not what is on top.
    this.drawBeams(beams, frames, dtMs);
    this.drawRocks(rocks, dtMs);
    this.drawRounds(rounds, canisters, frames);
    this.drawOverlays(frames, self, dtMs);

    if (self) {
      this.camera.update(self.x, self.y, self.vx, self.vy, topSpeed, dtMs);
    }

    // The roads the hull is inside are the ones it can be taken alongside in.
    const here = trulySelf;
    const p = palette();
    for (const roads of this.roads) {
      const inside = here !== undefined && Math.hypot(here.x - roads.x, here.y - roads.y) <= roads.reach;
      roads.node.tint = inside ? p.amber : p.rule;
      roads.node.alpha = inside ? 0.55 : 0.8;
    }

    const { x, y, shakeX, shakeY } = this.camera.state;
    // Leaning in: a little as the lane takes hold, more on the way down to a
    // berth. A movement of the whole view, so not under reduced motion.
    const lean = this.reducedMotion ? 1 : 1 + 0.07 * ease(this.spool) + 0.3 * ease(this.approach);
    const zoom = this.camera.state.zoom * lean;
    // What the world is drawn at: the camera's zoom, and the size of the
    // glass. A small glass draws the world smaller so that it shows enough
    // sky to fly by.
    const scale = zoom * this.fit;

    // Cull world objects outside the view. Submitting the star's corona when
    // it is off screen costs more fill than everything else in the scene.
    const halfW = this.width / 2 / (PX_PER_UNIT * scale);
    const halfH = this.height / 2 / (PX_PER_UNIT * scale);
    for (const item of this.cullable) {
      item.node.renderable =
        Math.abs(item.x - x) - item.radius < halfW && Math.abs(item.y - y) - item.radius < halfH;
    }

    this.worldLayer.scale.set(scale);
    this.worldLayer.position.set(
      this.width / 2 - x * PX_PER_UNIT * scale + shakeX,
      this.height / 2 - y * PX_PER_UNIT * scale + shakeY,
    );
    // The backdrop keeps the camera's zoom alone. Stars are not things in
    // the world: drawn smaller they would only be drawn dimmer, and the
    // nearest layer moves at a quarter of the world's pace, which is still
    // behind it at the least the world is ever drawn.
    this.backdrop.update(
      x * PX_PER_UNIT,
      y * PX_PER_UNIT,
      zoom,
      this.width,
      this.height,
      // The hull's own velocity, for the motes: what streaks past is the
      // world, at the speed the captain is actually making — and, as a lane
      // takes hold, space itself drawn out along the way the hull points.
      (self?.vx ?? 0) * PX_PER_UNIT + Math.cos(self?.angle ?? 0) * this.spool * this.spool * WARP_STREAK,
      (self?.vy ?? 0) * PX_PER_UNIT + Math.sin(self?.angle ?? 0) * this.spool * this.spool * WARP_STREAK,
    );
  }

  /**
   * The belt.
   *
   * A rock neither moves nor turns and its star never does either, so each
   * is baked once into a lit texture the first time it is seen and drawn as a
   * sprite from then on. Wear is not in the bake: a worked rock is the same
   * texture drawn smaller and duller, so a captain can see from across the
   * belt which somebody has already been at.
   */
  private drawRocks(rocks: readonly RockFrame[], dtMs: number): void {
    const g = this.rockMarks;
    g.clear();
    if (rocks.length === 0 && this.rockNodes.size === 0) return;

    const p = palette();
    const density = this.renderer.resolution || 1;
    // A bake is a pass through a costly shader. A belt is met from far off,
    // so its rocks are baked a few a frame rather than all in the first one.
    let bakes = ROCK_BAKES_PER_FRAME;

    for (const rock of rocks) {
      let node = this.rockNodes.get(rock.id);
      if (!node) {
        if (bakes <= 0) continue;
        bakes -= 1;
        const baked = bakeRock(
          this.renderer,
          rockShape(rock.seed, rock.radius, rock.x, rock.y),
          rock.seed,
          rock.radius,
          this.system.belt?.commodity ?? '',
          this.light.sun,
          PX_PER_UNIT * density,
        );
        const sprite = new Sprite(baked.texture);
        sprite.anchor.set(0.5);
        sprite.position.set(rock.x * PX_PER_UNIT, rock.y * PX_PER_UNIT);
        this.rockLayer.addChild(sprite);
        node = { sprite, baked };
        this.rockNodes.set(rock.id, node);
      }

      // A worked rock is the same rock, smaller and duller.
      const wear = rockWear(rock.left, rock.whole);
      node.sprite.scale.set((PX_PER_UNIT / node.baked.pxPerUnit) * wear.scale);
      const level = Math.round(255 * clamp(wear.tint, 0, 1));
      node.sprite.tint = (level << 16) | (level << 8) | level;

      // A rig at work throws the cut face into relief, and dust off it.
      const cut = this.cutAt(rock);
      if (cut) {
        g.circle(rock.x * PX_PER_UNIT, rock.y * PX_PER_UNIT, rock.radius * wear.scale * PX_PER_UNIT * 1.12).stroke({
          width: 1,
          color: p.amberDim,
          alpha: 0.5,
        });
        if (this.effects && this.fxRng.next() < (CUT_DUST_RATE * dtMs) / 1000) {
          this.effects.cut(cut.x, cut.y, Math.atan2(cut.y - rock.y, cut.x - rock.x));
        }
      }
    }

    if (this.rockNodes.size > rocks.length) {
      const present = new Set(rocks.map((rock) => rock.id));
      for (const [id, node] of this.rockNodes) {
        if (present.has(id)) continue;
        node.sprite.destroy();
        node.baked.destroy();
        this.rockNodes.delete(id);
      }
    }
  }

  /** Where one of this frame's beams is landing on this rock, if one is. */
  private cutAt(rock: RockFrame): { x: number; y: number } | undefined {
    for (const hit of this.beamHits) {
      if (Math.hypot(hit.x - rock.x, hit.y - rock.y) <= rock.radius * 1.4) return hit;
    }
    return undefined;
  }

  /**
   * Rounds and canisters.
   *
   * A round is a trail and a head: the trail a tapering ribbon into one
   * Graphics, the head a glint from the atlas, so it has a soft edge and a
   * hot middle rather than being a dot. The first frame a round is seen it
   * flashes at its muzzle, and a missile leaves smoke behind it all the way.
   * A canister is a small lit box, turning slowly, ringed when it is in reach.
   */
  private drawRounds(
    rounds: readonly ProjectileFrame[],
    canisters: readonly CanisterFrame[],
    frames: readonly ShipFrame[],
  ): void {
    const p = palette();
    const atlas = fxAtlas();
    const g = this.roundLayer;
    g.clear();

    let glint = 0;
    const takeGlint = (): Sprite => {
      let sprite = this.glints[glint];
      if (!sprite) {
        sprite = new Sprite(atlas.glow);
        sprite.anchor.set(0.5);
        sprite.blendMode = 'add';
        this.glintLayer.addChild(sprite);
        this.glints.push(sprite);
      }
      glint += 1;
      sprite.visible = true;
      return sprite;
    };

    const live = rounds.length > 0 ? new Set<string>() : undefined;
    for (const round of rounds) {
      const x = round.x * PX_PER_UNIT;
      const y = round.y * PX_PER_UNIT;
      const cos = Math.cos(round.angle);
      const sin = Math.sin(round.angle);

      // A missile is a bright head with a long trail; a gun round is a short
      // tracer. The trail is drawn as a tapering ribbon behind the head.
      const missile = round.kind === PROJECTILE_KIND.missile;
      const length = (missile ? 26 : 16) * PX_PER_UNIT * 0.5;
      const colour = missile ? p.danger : round.isMine ? p.amberBright : p.amber;

      const segments = 8;
      for (let i = 0; i < segments; i++) {
        const t0 = i / segments;
        const t1 = (i + 1) / segments;
        const width = (1 - t0) * (missile ? 3 : 2);
        g.moveTo(x - cos * length * t0, y - sin * length * t0)
          .lineTo(x - cos * length * t1, y - sin * length * t1)
          .stroke({ width, color: colour, alpha: (1 - t0) * 0.7 });
      }

      const head = takeGlint();
      head.position.set(x, y);
      head.tint = mixToWhite(colour);
      head.alpha = 0.95;
      head.scale.set((missile ? 22 : 13) / head.texture.width);

      live?.add(round.id);
      if (!this.roundsSeen.has(round.id)) {
        this.roundsSeen.add(round.id);
        // Whoever fired it is the nearest hull to where it first appears, and
        // the flash is carried along at that hull's own speed.
        if (this.effects) {
          let owner: ShipFrame | undefined;
          let nearest = MUZZLE_REACH * MUZZLE_REACH;
          for (const frame of frames) {
            const d = (frame.x - round.x) ** 2 + (frame.y - round.y) ** 2;
            if (d < nearest) {
              nearest = d;
              owner = frame;
            }
          }
          if (owner) this.effects.muzzle(round.x, round.y, round.angle, owner.vx, owner.vy, missile, colour);
        }
      } else if (missile) {
        this.effects?.trail(round.x - cos * 4, round.y - sin * 4, colour);
      }
    }
    for (let i = glint; i < this.glints.length; i++) this.glints[i]!.visible = false;

    // Forget rounds that are gone, so the set does not grow for a session.
    if (this.roundsSeen.size > 0) {
      for (const id of this.roundsSeen) if (!live?.has(id)) this.roundsSeen.delete(id);
    }

    canisters.forEach((canister, index) => {
      let sprite = this.canisterSprites[index];
      if (!sprite) {
        sprite = new Sprite(atlas.canister);
        sprite.anchor.set(0.5);
        this.canisterLayer.addChild(sprite);
        this.canisterSprites.push(sprite);
      }
      const x = canister.x * PX_PER_UNIT;
      const y = canister.y * PX_PER_UNIT;
      sprite.visible = true;
      sprite.position.set(x, y);
      sprite.scale.set((4.2 * PX_PER_UNIT) / sprite.texture.width);
      // Adrift: turning slowly, each at its own rate and from its own start.
      const turn = hashOf(canister.id);
      sprite.rotation = turn * 6.28 + (this.elapsedMs / 1000) * (0.25 + turn * 0.5);
      sprite.tint = canister.inReach ? 0xffffff : 0xb9c0c9;
      if (canister.inReach) {
        g.circle(x, y, 5 * PX_PER_UNIT).stroke({ width: 1, color: p.amberBright, alpha: 0.7 });
      }
    });
    for (let i = canisters.length; i < this.canisterSprites.length; i++) this.canisterSprites[i]!.visible = false;
  }

  /**
   * Held beams, all into one Graphics.
   *
   * A beam is state rather than an event: its entry exists for as long as the
   * trigger is down, so there is nothing to spawn and nothing to expire. The
   * line is rebuilt from the owner's pose every frame — which is what keeps it
   * welded to a mount while the hull turns — and the only thing carried
   * between frames is how far through its rise or fall it is.
   */
  private drawBeams(
    beams: readonly BeamFrame[],
    frames: readonly ShipFrame[],
    dtMs: number,
  ): void {
    const g = this.beamLayer;
    g.clear();
    this.beamHits.length = 0;
    if (beams.length === 0 && this.beamNodes.size === 0) return;

    this.poses.clear();
    for (const frame of frames) this.poses.set(frame.id, frame);

    // Anything still on the wire is marked below; what is left unmarked was
    // let go this tick and starts falling.
    for (const node of this.beamNodes.values()) node.holding = false;

    for (const beam of beams) {
      let node = this.beamNodes.get(beam.id);
      if (!node) {
        node = {
          level: 0,
          holding: true,
          owner: beam.owner,
          mount: beam.mount,
          angle: beam.angle,
          length: beam.length,
          hitting: beam.hitting,
        };
        this.beamNodes.set(beam.id, node);
      }
      node.holding = true;
      node.angle = beam.angle;
      node.length = beam.length;
      node.hitting = beam.hitting;
    }

    // Up on the arriving step and down on the leaving one. A weapon comes on
    // faster than it goes off, so the tail reads as the trigger coming up
    // rather than as a dropped frame.
    const { instant, quick } = motion();

    for (const [id, node] of this.beamNodes) {
      node.level = approachLevel(
        node.level,
        node.holding ? 1 : 0,
        dtMs,
        node.holding ? instant : quick,
      );
      if (!node.holding && node.level <= 0) {
        this.beamNodes.delete(id);
        continue;
      }

      // A hull with no pose this tick has nothing to hang a beam off, which
      // is what a shooter leaving the system looks like from here.
      const owner = this.poses.get(node.owner);
      if (!owner) {
        this.beamNodes.delete(id);
        continue;
      }

      const mount = this.mountsFor(owner.blueprint)[node.mount];
      if (mount) this.strokeBeam(g, mount, owner, node);
    }
  }

  /**
   * One beam: a soft surround, a living core, and a flare where it lands.
   *
   * Everything is drawn into the layer's single Graphics and scaled by the
   * node's level, so appearing and disappearing cost no display objects and
   * no allocation.
   */
  private strokeBeam(g: Graphics, mount: Mount, owner: ShipFrame, node: BeamNode): void {
    // Rising on the emphasis curve and falling on the exit curve, which is
    // what those tokens are for. The length is never animated: growing it
    // would read as a round travelling, which is the one thing a beam must
    // not look like.
    const level = node.holding ? easeEmphasis(node.level) : easeExit(node.level);
    if (level <= 0.01) return;

    const p = palette();
    const seg = beamSegment(mount, owner, node.angle, node.length);

    // Where it lands, for the rocks drawn under it: a rig's line stopping
    // on a rock is the only way the scene knows which one is being worked.
    if (node.hitting) this.beamHits.push({ x: seg.tipX, y: seg.tipY });

    const x0 = seg.muzzleX * PX_PER_UNIT;
    const y0 = seg.muzzleY * PX_PER_UNIT;
    const x1 = seg.tipX * PX_PER_UNIT;
    const y1 = seg.tipY * PX_PER_UNIT;

    // The captain's own beam is the bright amber all of their own fire is; a
    // hostile's is red, as its bracket is. A round gets no such distinction
    // because it is on screen for a tenth of a second, but a beam is held for
    // as long as somebody keeps it there, and one held on you is the most
    // important thing in the view.
    const colour = owner.isSelf ? p.amberBright : owner.hostile ? p.danger : p.amber;
    const core = mixToWhite(colour);

    // Heavier weapons draw heavier, within a narrow band: enough to tell a
    // lance from a cutter, not enough for either to stop looking like a beam.
    const heft = clamp(
      (mount.def.weapon?.damage ?? BEAM_REFERENCE_DAMAGE) / BEAM_REFERENCE_DAMAGE,
      0.85,
      1.3,
    );

    for (const pass of BEAM_SURROUND) {
      g.moveTo(x0, y0)
        .lineTo(x1, y1)
        .stroke({ width: pass.width * heft * level, color: colour, alpha: pass.alpha * level });
    }

    // The core in segments, so its width can wander along the length. Frozen
    // under reduced motion: the texture stays, the travel goes.
    const elapsed = this.reducedMotion ? 0 : this.elapsedMs;
    // Two mounts on one hull are offset in the wave, so a pair of beams does
    // not pulse in lockstep.
    const phase = mount.offsetY;
    for (let i = 0; i < BEAM_SEGMENTS; i++) {
      const t0 = i / BEAM_SEGMENTS;
      const t1 = (i + 1) / BEAM_SEGMENTS;
      const wave = beamRipple((t0 + t1) / 2, elapsed, phase);
      // The width wanders a little and the brightness a good deal more. At a
      // core this thin a tenth of a pixel cannot be seen, and a tenth of an
      // alpha can: widening it enough to read would make a bar rather than a
      // beam, so the variation is carried mostly by the light.
      const width = BEAM_CORE_PX * heft * level * wave;
      const alpha = clamp(0.95 * level * (1 + (wave - 1) * 3), 0, 1);
      g.moveTo(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0)
        .lineTo(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1)
        .stroke({ width, color: core, alpha });
    }

    // Bloom at the muzzle, where the power goes in.
    for (let ring = 2; ring >= 1; ring--) {
      g.circle(x0, y0, 2.4 * ring * heft * level).fill({ color: colour, alpha: 0.13 * level });
    }

    if (!node.hitting) return;

    // Where it lands, while it is actually on a hull: brighter and wider than
    // the line, so holding a beam on something looks different from sweeping
    // it past. The flare breathes with the same wave as the core.
    const flare = 6.5 * heft * level * beamRipple(1, elapsed, phase);
    for (let ring = 3; ring >= 1; ring--) {
      g.circle(x1, y1, flare * (ring / 3)).fill({ color: colour, alpha: 0.13 * level });
    }
    g.circle(x1, y1, BEAM_CORE_PX * 1.4 * heft * level).fill({ color: core, alpha: 0.9 * level });
  }

  /**
   * The owner's mounts, in the order the simulation numbers them.
   *
   * `BeamState.mount` indexes `mountsOf`, which both sides derive from the
   * same blueprint and the same catalogue, so resolving it here agrees with
   * the server by construction rather than by a second convention.
   */
  private mountsFor(blueprintId: string): readonly Mount[] {
    const cached = this.mountBooks.get(blueprintId);
    if (cached) return cached;

    const blueprint = this.blueprints.get(blueprintId);
    const mounts = blueprint ? mountsOf(placeAll(blueprint.placements, this.modules)) : [];
    this.mountBooks.set(blueprintId, mounts);
    return mounts;
  }

  /**
   * Damage, shields and the target bracket.
   *
   * Drawn in world space so they move with the hull, into one Graphics so the
   * cost does not scale with the number of modules on screen.
   */
  private drawOverlays(frames: readonly ShipFrame[], self: ShipFrame | undefined, dtMs: number): void {
    const p = palette();
    const g = this.overlayLayer;
    g.clear();
    // The overlay is drawn in world space, which the camera scales; a grid
    // line has to stay a hairline however close the camera comes.
    const hairline = GRID_LINE_PX / Math.max(0.25, this.camera.state.zoom * this.fit);

    for (const frame of frames) {
      const node = this.ships.get(frame.id);
      if (!node || frame.writtenOff) continue;

      const cos = Math.cos(frame.angle);
      const sin = Math.sin(frame.angle);
      const originX = frame.x * PX_PER_UNIT;
      const originY = frame.y * PX_PER_UNIT;

      this.drawScars(node, frame, dtMs);

      // The grid, in one of the two places it shows (the Loft is the other):
      // faint over a marked hull or one carrying damage, so a captain can read
      // which module took the hit.
      const damaged = node.maxHp.some((full, index) => (frame.moduleHp[index] ?? full) < full);
      if (frame.isTarget || damaged) this.drawGrid(g, node, frame, cos, sin, originX, originY, hairline);

      // The mark: a bracket, and hostiles read red whatever their paint.
      if (frame.isTarget || (frame.hostile && !frame.isSelf)) {
        const radius = Math.max(node.art.lengthUnits, node.art.widthUnits) * 0.75 * PX_PER_UNIT;
        const colour = frame.hostile ? p.danger : p.amber;
        const alpha = frame.isTarget ? 1 : 0.45;
        const arm = radius * 0.4;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const cx = originX + sx * radius;
          const cy = originY + sy * radius;
          g.moveTo(cx - sx * arm, cy).lineTo(cx, cy).lineTo(cx, cy - sy * arm);
        }
        g.stroke({ width: frame.isTarget ? 2 : 1, color: colour, alpha });
      }
    }

    if (self && this.spool > 0) this.drawSpool(self, this.spool, true);
    // Anybody else's lane is seen taking hold as well: a ring closing on a
    // hull is the warning that it is about to be somewhere else.
    for (const frame of frames) {
      if (!frame.isSelf && frame.spool > 0 && !frame.writtenOff) this.drawSpool(frame, frame.spool, false);
    }

    // Lead indicator: where to aim so a fixed gun's round and the mark meet.
    const mark = frames.find((f) => f.isTarget);
    if (self && mark && this.leadPointOf) {
      const lead = this.leadPointOf(self, mark);
      if (lead) {
        const lx = lead.x * PX_PER_UNIT;
        const ly = lead.y * PX_PER_UNIT;
        g.circle(lx, ly, 5).stroke({ width: 1.5, color: p.amber, alpha: 0.9 });
        g.moveTo(lx - 9, ly).lineTo(lx - 4, ly);
        g.moveTo(lx + 4, ly).lineTo(lx + 9, ly);
        g.moveTo(lx, ly - 9).lineTo(lx, ly - 4);
        g.moveTo(lx, ly + 4).lineTo(lx, ly + 9);
        g.stroke({ width: 1, color: p.amber, alpha: 0.7 });
      }
    }
  }

  /**
   * A hull's modules as faint outlines, turned with it, inset so neighbours
   * read as separate. A module that has taken damage is outlined in the danger
   * colour and filled in proportion to what it has lost.
   */
  private drawGrid(
    g: Graphics,
    node: ShipNode,
    frame: ShipFrame,
    cos: number,
    sin: number,
    originX: number,
    originY: number,
    width: number,
  ): void {
    const p = palette();
    const at = (x: number, y: number): [number, number] => [
      originX + (x * cos - y * sin) * PX_PER_UNIT,
      originY + (x * sin + y * cos) * PX_PER_UNIT,
    ];
    node.art.moduleRects.forEach((rect, index) => {
      const full = node.maxHp[index] ?? 1;
      const hp = frame.moduleHp[index] ?? full;
      const lost = full > 0 ? clamp(1 - hp / full, 0, 1) : 0;
      const x0 = rect.x + GRID_INSET;
      const y0 = rect.y + GRID_INSET;
      const x1 = rect.x + rect.width - GRID_INSET;
      const y1 = rect.y + rect.height - GRID_INSET;
      const points = [...at(x0, y0), ...at(x1, y0), ...at(x1, y1), ...at(x0, y1)];
      // Faint: the hull is the picture, and the grid only says where on it.
      if (lost > 0) {
        g.poly(points).fill({ color: p.danger, alpha: 0.04 + 0.12 * lost });
        g.poly(points).stroke({ width, color: p.danger, alpha: 0.2 + 0.25 * lost });
      } else {
        g.poly(points).stroke({ width, color: p.textSecondary, alpha: frame.isTarget ? 0.14 : 0.08 });
      }
    });
  }

  /**
   * What damage has left on a hull: soot on a module past half, and on a dead
   * one an ember that gutters and a leak of smoke. Sprites on the hull
   * itself, so they turn with it, made the first time a module needs one and
   * taken away if it is ever made good.
   */
  private drawScars(node: ShipNode, frame: ShipFrame, dtMs: number): void {
    const atlas = fxAtlas();
    const p = palette();
    const cos = Math.cos(frame.angle);
    const sin = Math.sin(frame.angle);

    node.art.moduleRects.forEach((rect, index) => {
      const full = node.maxHp[index] ?? 1;
      const hp = frame.moduleHp[index];
      const fraction = hp === undefined || full <= 0 ? 1 : hp / full;
      let scar = node.scars.get(index);

      if (fraction > 0.5) {
        if (scar) {
          scar.scorch.destroy();
          scar.ember?.destroy();
          node.scars.delete(index);
        }
        return;
      }

      const cx = (rect.x + rect.width / 2) * PX_PER_UNIT;
      const cy = (rect.y + rect.height / 2) * PX_PER_UNIT;
      const span = Math.min(rect.width, rect.height) * PX_PER_UNIT;

      if (!scar) {
        const scorch = new Sprite(atlas.scorch[index % atlas.scorch.length]);
        scorch.anchor.set(0.5);
        scorch.position.set(cx, cy);
        scorch.rotation = index * 2.4;
        node.root.addChild(scorch);
        scar = { scorch, ember: undefined };
        node.scars.set(index, scar);
      }
      // Wider and blacker the worse it is.
      const worse = clamp(1 - fraction * 2, 0, 1);
      scar.scorch.scale.set((span * (1.15 + 0.5 * worse)) / scar.scorch.texture.width);
      scar.scorch.alpha = 0.4 + 0.5 * worse;

      if (fraction > 0) {
        if (scar.ember) {
          scar.ember.destroy();
          scar.ember = undefined;
        }
        return;
      }

      if (!scar.ember) {
        const ember = new Sprite(atlas.glow);
        ember.anchor.set(0.5);
        ember.blendMode = 'add';
        ember.position.set(cx, cy);
        ember.tint = mix(p.danger, p.amberBright, 0.4);
        node.root.addChild(ember);
        scar.ember = ember;
      }
      // Guttering: two rates that never quite line up.
      const now = this.elapsedMs / 1000;
      const flicker = 0.55 + 0.25 * Math.sin(now * 9.1 + index * 1.9) + 0.2 * Math.sin(now * 23.7 + index);
      scar.ember.alpha = frame.writtenOff ? 0 : clamp(flicker, 0.15, 1) * 0.75;
      scar.ember.scale.set((span * 0.9) / scar.ember.texture.width);

      // And the leak, in the world's frame: it is left behind as the hull goes on.
      if (this.effects && !frame.writtenOff && this.fxRng.next() < (VENT_RATE * dtMs) / 1000) {
        const mx = rect.x + rect.width / 2;
        const my = rect.y + rect.height / 2;
        this.effects.vent(frame.x + mx * cos - my * sin, frame.y + mx * sin + my * cos, frame.vx, frame.vy);
      }
    });
  }

  /**
   * A hull as it is drawn this frame.
   *
   * Usually where it is. One being taken alongside is drawn going down: eased
   * across to the middle of the berth's world, growing smaller, and gone into
   * it at the end. One first seen beside a berth is drawn coming up the same
   * way. The simulation's hull does neither — it sits where the captain left
   * it until the berth has it — so this is the one place the picture and the
   * position part company, for a couple of seconds and on purpose.
   */
  private staged(frame: ShipFrame): ShipFrame {
    let sighting = this.sightings.get(frame.id);
    if (!sighting) {
      sighting = this.sight(frame);
      this.sightings.set(frame.id, sighting);
    }
    sighting.x = frame.x;
    sighting.y = frame.y;
    sighting.angle = frame.angle;
    sighting.spool = frame.spool;
    sighting.scale = 1;
    sighting.alpha = 1;

    let toward: { readonly x: number; readonly y: number } | undefined;
    let k = 0;
    if (frame.landing > 0) {
      toward = this.system.ports.find((port) => port.id === frame.landingAt);
      k = ease(frame.landing);
      // Somebody else's hull goes into the world; the captain's own has an
      // iris closing on it and does not need to fade as well.
      if (toward && !frame.isSelf) sighting.alpha = 1 - ease((frame.landing - 0.7) / 0.3);
    } else if (sighting.liftFrom) {
      const t = (this.elapsedMs - sighting.atMs) / LIFT_MS;
      if (t >= 1) sighting.liftFrom = undefined;
      else {
        toward = sighting.liftFrom;
        k = 1 - ease(t);
        sighting.alpha = Math.min(1, t * 5);
      }
    }
    if (!toward || k <= 0) return frame;

    sighting.scale = 1 - DESCENT_SHRINK * k;
    return { ...frame, x: frame.x + (toward.x - frame.x) * k, y: frame.y + (toward.y - frame.y) * k };
  }

  /** A hull seen for the first time: where it came from, and a lane's flash if it came by one. */
  private sight(frame: ShipFrame): Sighting {
    const berth = this.system.ports.find(
      (port) => Math.hypot(port.x - frame.x, port.y - frame.y) <= port.radius + LANDING_RANGE,
    );
    // Every hull is new to a view that has just opened. Only the captain's
    // own, off a berth, is known to have just come up.
    const fresh = this.elapsedMs > SETTLE_MS;
    const lifting = berth !== undefined && (fresh || (frame.isSelf && this.launched));
    if (!berth && fresh && !frame.writtenOff) {
      this.effects?.laneFlash(frame.x, frame.y, frame.angle, true);
    }
    return {
      atMs: this.elapsedMs,
      liftFrom: lifting ? { x: berth.x, y: berth.y } : undefined,
      x: frame.x,
      y: frame.y,
      angle: frame.angle,
      spool: frame.spool,
      scale: 1,
      alpha: 1,
    };
  }

  /** Let go of hulls that are no longer in the sky, marking where a lane took one. */
  private forget(present: readonly ShipFrame[]): void {
    // Not on the count alone: one hull leaving as another arrives leaves the
    // count where it was.
    if (this.sightings.size === present.length && present.every((frame) => this.sightings.has(frame.id))) {
      return;
    }
    const here = new Set(present.map((frame) => frame.id));
    for (const [id, sighting] of this.sightings) {
      if (here.has(id)) continue;
      if (sighting.spool >= LANE_TOOK_FROM) {
        this.effects?.laneFlash(sighting.x, sighting.y, sighting.angle, false);
      }
      this.sightings.delete(id);
    }
  }

  /**
   * What the glass is showing: the world point at its middle and how many
   * pixels a world unit is there. For anything drawn over the sky from
   * outside it, which has to agree with the sky about where things are.
   */
  get glass(): { x: number; y: number; scale: number; width: number; height: number } {
    return {
      x: this.camera.state.x,
      y: this.camera.state.y,
      scale: PX_PER_UNIT * this.worldLayer.scale.x,
      width: this.width,
      height: this.height,
    };
  }

  /** Which way the captain's own helm is over this frame. */
  setHelm(turn: -1 | 0 | 1): void {
    this.helm = turn;
  }

  /**
   * The captain's own manoeuvring jets, while the helm is over.
   *
   * A thruster ahead of the centre of mass pushes the bow the way the hull
   * is turning and one astern pushes the stern the other way, so each fires
   * out of the side it is pushing away from. Only the captain's own: nobody
   * else's helm is on the wire.
   */
  private drawJets(node: ShipNode, frame: ShipFrame, dtMs: number): void {
    if (this.helm === 0 || !this.effects || node.art.thrusters.length === 0) return;
    this.jetDue += (dtMs / 1000) * JET_RATE;
    if (this.jetDue < 1) return;
    this.jetDue = 0;

    const cos = Math.cos(frame.angle);
    const sin = Math.sin(frame.angle);
    for (const thruster of node.art.thrusters) {
      // Positive turn swings the bow toward the hull's own +y.
      const side = (thruster.x >= 0 ? -1 : 1) * this.helm;
      const lx = thruster.x;
      const ly = thruster.y + side * 2.5;
      const out = frame.angle + (side * Math.PI) / 2;
      this.effects.jet(
        frame.x + lx * cos - ly * sin,
        frame.y + lx * sin + ly * cos,
        out,
        frame.vx,
        frame.vy,
      );
    }
  }

  /** The captain's own hull has just come off a berth, so it is drawn coming up. */
  launchedFromBerth(): void {
    this.launched = true;
  }

  /**
   * A lane taking hold of the captain's hull: a ring that closes on it as
   * the spool rises, ticks turning round the ring faster and faster, and
   * streaks of light falling inward from every side. Drawn into the beams'
   * additive layer, because it is light. Under reduced motion the ring holds
   * its closing but nothing turns or falls.
   */
  private drawSpool(self: ShipFrame, t: number, own: boolean): void {
    const p = palette();
    const g = this.beamLayer;
    const now = this.reducedMotion ? 0 : this.elapsedMs / 1000;
    const cx = self.x * PX_PER_UNIT;
    const cy = self.y * PX_PER_UNIT;
    const node = this.ships.get(self.id);
    const base = (node ? Math.max(node.art.lengthUnits, node.art.widthUnits) : 40) * 0.75 * PX_PER_UNIT;
    const radius = base * (3.4 - 2.2 * ease(t));

    g.circle(cx, cy, radius).stroke({ width: 1 + 1.5 * t, color: p.amber, alpha: 0.15 + 0.55 * t });
    g.circle(cx, cy, radius * 1.18).stroke({ width: 1, color: p.amberDim, alpha: 0.1 + 0.25 * t });

    const ticks = 16;
    const turn = now * (0.4 + 2.4 * t);
    for (let i = 0; i < ticks; i++) {
      const bearing = turn + (i / ticks) * Math.PI * 2;
      const cos = Math.cos(bearing);
      const sin = Math.sin(bearing);
      const inner = radius * 1.04;
      const outer = radius * (1.09 + 0.07 * t);
      g.moveTo(cx + cos * inner, cy + sin * inner).lineTo(cx + cos * outer, cy + sin * outer);
    }
    g.stroke({ width: 1, color: p.amberBright, alpha: 0.2 + 0.5 * t });

    // The sky falling in on the hull is what the captain in it sees.
    if (this.reducedMotion || !own) return;
    const streaks = 30;
    for (let i = 0; i < streaks; i++) {
      // Fixed bearings, each falling inward on its own clock.
      const bearing = ((i * 0.618034) % 1) * Math.PI * 2;
      const phase = (i * 0.381966 + now * (0.35 + 1.6 * t)) % 1;
      const far = radius * (1.3 + 2.6 * (1 - phase));
      const near = Math.max(radius * 1.22, far - (18 + 130 * t) * (0.4 + 0.6 * phase));
      const cos = Math.cos(bearing);
      const sin = Math.sin(bearing);
      g.moveTo(cx + cos * far, cy + sin * far)
        .lineTo(cx + cos * near, cy + sin * near)
        .stroke({ width: 1, color: p.amberBright, alpha: t * 0.6 * Math.sin(phase * Math.PI) });
    }
  }

  /** A struck shield's flare, falling away; nothing at all while it is merely up. */
  private drawShield(node: ShipNode, dtMs: number): void {
    if (node.shieldFlash <= 0) {
      if (node.aura.visible) node.aura.visible = false;
      return;
    }
    node.shieldFlash = Math.max(0, node.shieldFlash - dtMs / SHIELD_FLASH_MS);
    const level = node.shieldFlash * node.shieldFlash;
    node.aura.visible = true;
    node.aura.position.copyFrom(node.root.position);
    node.shieldArc.alpha = level;
    node.shieldShell.alpha = level * 0.22;
  }

  /** Supplied by the flight loop, which knows the hull's muzzle velocity. */
  leadPointOf:
    | ((self: ShipFrame, mark: ShipFrame) => { x: number; y: number } | undefined)
    | undefined;

  /**
   * The engine plume, scaled by throttle.
   *
   * A flame to a nozzle, from the atlas: a wide amber envelope, a white-hot
   * core inside it, and a glow at the throat. Length follows the throttle and
   * flutters at 12 Hz, so the flame is alive rather than a cone; at idle only
   * the banked glow is left, so an engine never looks switched off.
   */
  private drawPlume(node: ShipNode, throttle: number, dtMs: number, dead = false): void {
    // Smooth the throttle so the plume does not pop between input frames.
    const target = clamp(throttle, 0, 1);
    const blend = 1 - Math.exp(-dtMs / 90);
    node.lastThrottle += (target - node.lastThrottle) * blend;
    const t = node.lastThrottle;
    const seconds = this.elapsedMs / 1000;

    for (const [index, nozzle] of node.art.nozzles.entries()) {
      const flame = node.flames[index];
      if (!flame) continue;
      const halfWidth = nozzle.halfWidth * PX_PER_UNIT;

      if (dead) {
        flame.outer.visible = false;
        flame.core.visible = false;
        flame.glow.visible = false;
        continue;
      }

      // The throat: banked at idle, blooming with the burn.
      flame.glow.visible = true;
      flame.glow.alpha = 0.3 + 0.5 * t;
      flame.glow.scale.set((halfWidth * (2.4 + 2.2 * t)) / flame.glow.texture.width);

      const burning = t >= 0.02;
      flame.outer.visible = burning;
      flame.core.visible = burning;
      if (!burning) continue;

      // Length scales with throttle, per the art direction's plume recipe,
      // with a 12 Hz flutter and a slower breath under it.
      const flutter =
        1 + Math.sin(seconds * 12 * Math.PI * 2 + flame.phase) * 0.06 + Math.sin(seconds * 3.1 + flame.phase * 2) * 0.03;
      const length = (18 + 46 * t) * (PX_PER_UNIT / 2) * flutter;
      const texture = flame.outer.texture;

      flame.outer.scale.set(length / texture.width, (halfWidth * 2.9) / texture.height);
      flame.outer.alpha = 0.3 + 0.45 * t;
      flame.core.scale.set((length * 0.62) / texture.width, (halfWidth * 1.5) / texture.height);
      flame.core.alpha = 0.55 + 0.4 * t;
    }
  }

  destroy(): void {
    for (const node of this.ships.values()) {
      node.lit.destroy();
      node.aura.destroy({ children: true });
      node.root.destroy({ children: true });
    }
    this.ships.clear();
    for (const art of this.hullArt.values()) art.material.destroy();
    this.hullArt.clear();
    for (const world of this.worlds) world.destroy();
    this.worlds.length = 0;
    for (const node of this.rockNodes.values()) node.baked.destroy();
    this.rockNodes.clear();
    this.beamNodes.clear();
    this.mountBooks.clear();
    this.poses.clear();
    this.backdrop.destroy();
    this.root.destroy({ children: true });
  }
}

/** Smoothstep on 0..1: slow away, slow home. */
function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** A number in 0..1 from an id, the same every time, for what should differ but not flicker. */
function hashOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return ((h >>> 0) % 1000) / 1000;
}

/** Push a colour toward white, for the hot head of a round. */
function mixToWhite(colour: number): number {
  return mix(colour, 0xffffff, 0.55);
}
