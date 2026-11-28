/**
 * Combat effects.
 *
 * Spec section 4: additive particles with real textures, not plain circles;
 * explosions in stages; projectiles that leave trails. Every particle here is
 * a sprite from the effects atlas (`fx/atlas.ts`) — a soft glow, a streak, a
 * puff of smoke, a ring, a chunk of plate — tinted and blended as its recipe
 * asks, pooled, and drawn through two ParticleContainers: light added over
 * the scene, and smoke and debris laid on it. The budget is three thousand on
 * screen; the pool is that large and no larger, and a recipe that cannot get
 * a particle goes without rather than grow it.
 *
 * Every recipe follows the one in `docs/ART_DIRECTION.md`. Effects are
 * presentation: nothing in this file decides an outcome.
 */

import { Container, Particle, ParticleContainer, type Texture } from 'pixi.js';
import { Rng, clamp } from '@marque/shared';

import { interceptAlpha, interceptScale, motion } from './beams.ts';
import { PX_PER_UNIT } from './camera.ts';
import { fxAtlas, type FxAtlas } from './fx/atlas.ts';
import { mix, palette } from './palette.ts';

/** How a particle behaves over its life. */
type Kind =
  /** A soft point of light that swells or shrinks. */
  | 'glow'
  /** A streak laid along its own velocity, as long as it is fast. */
  | 'spark'
  /** A puff that swells, slows and thins. */
  | 'smoke'
  /** A ring that opens. */
  | 'ring'
  /** A chunk that tumbles and keeps its momentum. */
  | 'debris';

interface Mote {
  live: boolean;
  kind: Kind;
  additive: boolean;
  readonly sprite: Particle;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Negative while it is waiting its turn: a stage that starts late. */
  ageMs: number;
  lifeMs: number;
  /** Size across, in world units, at birth and at death. */
  size0: number;
  size1: number;
  angle: number;
  spin: number;
  colour0: number;
  colour1: number;
  alpha: number;
  /** How the alpha falls: 1 is a straight line to nothing, higher holds on. */
  hold: number;
  /** Per second; what slows gas and leaves shot alone. */
  drag: number;
}

/** Hard ceiling so a long fight cannot grow the pool without bound. */
const MAX_PARTICLES = 3000;

/**
 * What fire cools to. Not the palette's danger red, which is a signal and
 * means a hostile: an ember orange, which is only ever a thing burning.
 */
const EMBER = 0xd2501c;
const CINDER = 0x5a1c0c;

/** Seconds of travel a spark's streak covers. */
const SPARK_REACH = 0.045;

export class Effects {
  readonly view = new Container();

  private readonly lit: ParticleContainer;
  private readonly solid: ParticleContainer;
  private readonly atlas: FxAtlas;

  private readonly pool: Mote[] = [];
  private readonly rng: Rng;
  private live = 0;

  /** Where the pool resumes scanning, so spawning stays O(1) amortised. */
  private cursor = 0;

  /**
   * How much of the effect budget to spend, 0..1.
   *
   * The graphics quality setting scales effects down and never gameplay:
   * a thinner spray of sparks is the same fight, which is what spec section
   * 3 asks for. Every recipe multiplies its count by this.
   */
  private density = 1;

  constructor(
    seed = 'effects',
    private reducedMotion = false,
  ) {
    this.rng = new Rng(seed);
    this.atlas = fxAtlas();

    const dynamicProperties = { vertex: true, position: true, rotation: true, uvs: true, color: true };
    this.solid = new ParticleContainer({ dynamicProperties, texture: this.atlas.glow });
    this.lit = new ParticleContainer({ dynamicProperties, texture: this.atlas.glow });
    this.lit.blendMode = 'add';
    // Smoke and debris are solid; flame and sparks are light.
    this.view.addChild(this.solid, this.lit);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        live: false,
        kind: 'glow',
        additive: true,
        sprite: new Particle({ texture: this.atlas.glow, anchorX: 0.5, anchorY: 0.5 }),
        x: 0, y: 0, vx: 0, vy: 0,
        ageMs: 0, lifeMs: 0, size0: 1, size1: 1, angle: 0, spin: 0,
        colour0: 0xffffff, colour1: 0xffffff, alpha: 1, hold: 1, drag: 0,
      });
    }
  }

  /** As the camera's, so the setting can change without rebuilding the view. */
  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  /** How thick the effects are drawn. Gameplay is untouched either way. */
  setDensity(density: number): void {
    this.density = Math.min(1, Math.max(0.15, density));
  }

  /** A recipe's count, thinned by the quality setting. */
  private some(count: number): number {
    return Math.max(1, Math.round(count * this.density));
  }

  get activeCount(): number {
    return this.live;
  }

  // --- Recipes ------------------------------------------------------------

  /**
   * A round stopped by shields, at the point it struck: a cold glint and a
   * few sparks thrown sideways along the surface. The arc that flares across
   * the shield itself is the scene's, because it has to ride with the hull.
   */
  shieldHit(x: number, y: number, normal: number): void {
    const p = palette();
    this.spawn('glow', true, x, y, 0, 0, 150, 7, 14, mix(p.shield, 0xffffff, 0.6), p.shield, 0.9, 1.4);
    for (let i = 0; i < this.some(5); i++) {
      // Along the shield, not out from it: the round did not get through.
      const side = this.rng.next() < 0.5 ? -1 : 1;
      const bearing = normal + side * (Math.PI / 2 + this.rng.range(-0.5, 0.3));
      const speed = this.rng.range(60, 190);
      this.spawn(
        'spark', true, x, y, Math.cos(bearing) * speed, Math.sin(bearing) * speed,
        this.rng.range(120, 220), 0.9, 0.5, mix(p.shield, 0xffffff, 0.7), p.shield, 0.9, 1,
      );
    }
  }

  /** A round that reached the hull: a white flash, sparks, a wisp of smoke. */
  hullHit(x: number, y: number, normal: number): void {
    const p = palette();
    // The flash: very short, very bright, at the point itself.
    this.spawn('glow', true, x, y, 0, 0, 70, 9, 5, 0xffffff, p.amberBright, 1, 1);
    this.spawn('glow', true, x, y, 0, 0, 200, 5, 11, p.amberBright, EMBER, 0.55, 1.2);

    for (let i = 0; i < this.some(10); i++) {
      const bearing = normal + this.rng.range(-1.1, 1.1);
      const speed = this.rng.range(50, 230);
      this.spawn(
        'spark', true, x, y, Math.cos(bearing) * speed, Math.sin(bearing) * speed,
        this.rng.range(140, 260), this.rng.range(0.7, 1.3), 0.4,
        mix(p.amberBright, 0xffffff, this.rng.next() * 0.6), p.amber, 1, 1,
      );
    }

    const drift = this.rng.range(8, 20);
    this.spawn(
      'smoke', false, x, y, Math.cos(normal) * drift, Math.sin(normal) * drift,
      this.rng.range(500, 800), 3, 9, 0x2a2f38, 0x12161c, 0.35, 1,
    );
  }

  /**
   * Point defense taking a round down, at the round's position.
   *
   * This has to be told apart from a hull hit out of the corner of an eye, so
   * it differs in all three of the things that carry that: it is shorter (the
   * instant step against the hull hit's 220ms), it is smaller (a handful of
   * short sparks against ten long ones), and it is blue rather than amber.
   * Blue is already the colour of something being stopped — shield bars and
   * shield flares both — and it cannot be confused with the amber-to-white
   * sparks of damage landing. It is not a shield flare either: that is an arc
   * hugging a hull, and this is a point out in space where the round was.
   *
   * Nothing here shakes the camera. A shake is the thing that says the hull
   * took it, and the whole point of this effect is that the hull did not.
   */
  defenseIntercept(x: number, y: number): void {
    const p = palette();
    const m = motion();

    // A thin ring with a bright centre, which reads as a thing that went off
    // rather than a thing that landed. Held still under reduced motion.
    const grown = 5.6;
    const from = this.reducedMotion ? grown : grown * interceptScale(0, false);
    const ring = this.spawn('ring', true, x, y, 0, 0, m.instant, from, grown, p.shield, p.shield, 0.85 * interceptAlpha(0), 1);
    if (ring) ring.hold = 1;
    this.spawn('glow', true, x, y, 0, 0, m.instant, 4, 3, mix(p.shield, 0xffffff, 0.55), p.shield, 0.8, 1);

    // A burst in every direction: a round coming apart, with no normal to
    // fan away from, which also keeps the shape distinct from a hull hit.
    for (let i = 0; i < this.some(5); i++) {
      const bearing = this.rng.range(-Math.PI, Math.PI);
      const speed = this.rng.range(25, 95);
      this.spawn(
        'spark', true, x, y, Math.cos(bearing) * speed, Math.sin(bearing) * speed,
        this.rng.range(m.instant, m.quick), this.rng.range(0.35, 0.8), 0.3,
        mix(p.shield, 0xffffff, this.rng.next() * 0.45), p.shield, 1, 1,
      );
    }
  }

  /**
   * A gun going off: a flare at the muzzle, thrown forward, and gone in the
   * time it takes to notice. `heavy` is a missile leaving its rack: a wider
   * bloom and a puff of smoke left behind.
   */
  muzzle(x: number, y: number, angle: number, vx: number, vy: number, heavy: boolean, colour: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const push = heavy ? 30 : 70;
    this.spawn(
      'glow', true, x, y, vx + cos * push, vy + sin * push,
      heavy ? 160 : 70, heavy ? 6 : 4.5, heavy ? 10 : 2.5, 0xffffff, colour, 0.95, 1,
    );
    this.spawn('spark', true, x, y, vx + cos * 260, vy + sin * 260, heavy ? 120 : 60, 1.6, 0.6, 0xffffff, colour, 0.9, 1);
    if (heavy) {
      this.spawn('smoke', false, x, y, vx * 0.6 - cos * 14, vy * 0.6 - sin * 14, 700, 3, 10, 0x3a3f48, 0x14181e, 0.4, 1);
    }
  }

  /**
   * A manoeuvring jet: a short pale tongue from a thruster, for as long as
   * the helm is over. Cold gas, so white toward the shield's blue and never
   * the engine's amber.
   */
  jet(x: number, y: number, angle: number, vx: number, vy: number): void {
    const p = palette();
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const speed = this.rng.range(70, 130);
    this.spawn(
      'glow', true, x, y, vx + cos * speed, vy + sin * speed,
      this.rng.range(90, 150), 1.4, 3.4, 0xffffff, mix(p.shield, 0xffffff, 0.6), 0.5, 1, 3,
    );
  }

  /**
   * A lane taking a hull or letting one go, seen from outside it.
   *
   * A hard white point where the hull is, a ring opening off it, and the
   * light drawn out along the heading: forward for a hull that has gone,
   * astern and dying for one that has just arrived. White and the shield's
   * blue, never amber: amber here is a thing the captain themselves is doing.
   */
  laneFlash(x: number, y: number, angle: number, arriving: boolean): void {
    const p = palette();
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pale = mix(p.shield, 0xffffff, 0.75);
    this.spawn('glow', true, x, y, 0, 0, 320, arriving ? 26 : 34, 5, 0xffffff, pale, 1, 1.3);
    this.spawn('ring', true, x, y, 0, 0, 460, 10, arriving ? 90 : 70, 0xffffff, p.shield, 0.6, 1);
    const way = arriving ? -1 : 1;
    for (let i = 0; i < this.some(16); i++) {
      const off = this.rng.range(-9, 9);
      const speed = this.rng.range(500, 1700) * way;
      this.spawn(
        'spark', true, x - sin * off, y + cos * off, cos * speed, sin * speed,
        this.rng.range(160, 380), 1.5, 0.5, 0xffffff, pale, 0.9, 1, arriving ? 5 : 0,
      );
    }
  }

  /** What a missile leaves behind it: a hot point cooling into a thread of smoke. */
  trail(x: number, y: number, colour: number): void {
    if (this.rng.next() > this.density) return;
    this.spawn('glow', true, x, y, 0, 0, 220, 2.6, 1, mix(colour, 0xffffff, 0.5), colour, 0.6, 1);
    if (this.rng.next() < 0.5) {
      this.spawn(
        'smoke', false, x, y, this.rng.range(-4, 4), this.rng.range(-4, 4),
        this.rng.range(500, 900), 1.6, 5, 0x3a3f48, 0x14181e, 0.22, 1,
      );
    }
  }

  /** A dead module leaking: a little smoke, and now and then a spark. */
  vent(x: number, y: number, vx: number, vy: number): void {
    const p = palette();
    const bearing = this.rng.range(-Math.PI, Math.PI);
    const drift = this.rng.range(4, 16);
    this.spawn(
      'smoke', false, x, y, vx * 0.85 + Math.cos(bearing) * drift, vy * 0.85 + Math.sin(bearing) * drift,
      this.rng.range(700, 1300), 2, this.rng.range(6, 10), 0x30353e, 0x101318, 0.3, 1,
    );
    if (this.rng.next() < 0.35) {
      const speed = this.rng.range(30, 110);
      this.spawn(
        'spark', true, x, y, vx + Math.cos(bearing) * speed, vy + Math.sin(bearing) * speed,
        this.rng.range(160, 320), 0.7, 0.3, p.amberBright, EMBER, 1, 1,
      );
    }
  }

  /** Dust thrown off a rock where a rig is cutting it. */
  cut(x: number, y: number, normal: number): void {
    const p = palette();
    const bearing = normal + this.rng.range(-0.9, 0.9);
    const speed = this.rng.range(20, 90);
    this.spawn(
      'spark', true, x, y, Math.cos(bearing) * speed, Math.sin(bearing) * speed,
      this.rng.range(160, 300), 0.7, 0.3, p.amberBright, p.amberDim, 0.9, 1,
    );
    if (this.rng.next() < 0.3) {
      this.spawn(
        'smoke', false, x, y, Math.cos(bearing) * 10, Math.sin(bearing) * 10,
        this.rng.range(500, 900), 2, 7, 0x4a4640, 0x1a1816, 0.25, 1,
      );
    }
  }

  /**
   * A hull written off, in stages: flash, fireball, sparks, debris,
   * shockwave, smoke. Durations scale with the hull's size.
   */
  explosion(x: number, y: number, vx: number, vy: number, hullSize: number): void {
    const p = palette();
    const scale = 0.8 + 0.4 * clamp(hullSize, 0, 2);

    // Flash: white, wider than the hull, and over almost at once.
    this.spawn('glow', true, x, y, vx, vy, 90, 60 * scale, 90 * scale, 0xffffff, p.amberBright, 1, 1);
    this.spawn('glow', true, x, y, vx, vy, 420 * scale, 30 * scale, 70 * scale, p.amberBright, EMBER, 0.6, 1.3);

    // Fireball: lobes of flame that swell out, redden and slow.
    for (let i = 0; i < this.some(22); i++) {
      const bearing = this.rng.range(-Math.PI, Math.PI);
      const speed = this.rng.range(10, 80) * scale;
      const reach = this.rng.range(0, 8);
      this.spawn(
        'glow', true,
        x + Math.cos(bearing) * reach, y + Math.sin(bearing) * reach,
        vx * 0.3 + Math.cos(bearing) * speed, vy * 0.3 + Math.sin(bearing) * speed,
        this.rng.range(220, 420) * scale, this.rng.range(9, 20) * scale, this.rng.range(20, 36) * scale,
        mix(0xffffff, p.amberBright, this.rng.range(0.3, 1)), CINDER, 0.8, 1.2, 1.6,
      );
    }
    // And the dark that follows the flame out: what was burning.
    for (let i = 0; i < this.some(8); i++) {
      const bearing = this.rng.range(-Math.PI, Math.PI);
      const speed = this.rng.range(8, 50) * scale;
      const mote = this.spawn(
        'smoke', false, x, y, vx * 0.3 + Math.cos(bearing) * speed, vy * 0.3 + Math.sin(bearing) * speed,
        this.rng.range(700, 1100) * scale, 10 * scale, this.rng.range(26, 40) * scale, 0x3a2a20, 0x12151a, 0.5, 1, 1.6,
      );
      if (mote) mote.ageMs = -120;
    }

    // Sparks.
    for (let i = 0; i < this.some(30); i++) {
      const bearing = this.rng.range(-Math.PI, Math.PI);
      const speed = this.rng.range(60, 320) * scale;
      this.spawn(
        'spark', true, x, y, vx * 0.2 + Math.cos(bearing) * speed, vy * 0.2 + Math.sin(bearing) * speed,
        this.rng.range(320, 620), this.rng.range(0.8, 1.6), 0.4,
        mix(p.amberBright, 0xffffff, this.rng.next() * 0.5), EMBER, 1, 1, 0.6,
      );
    }

    // Tumbling debris: plate, lit on one side, keeping the hull's way on it.
    const pieces = 5 + Math.floor(this.rng.next() * 6);
    for (let i = 0; i < this.some(pieces); i++) {
      const bearing = this.rng.range(-Math.PI, Math.PI);
      const speed = this.rng.range(20, 100) * scale;
      const mote = this.spawn(
        'debris', false, x, y, vx * 0.6 + Math.cos(bearing) * speed, vy * 0.6 + Math.sin(bearing) * speed,
        this.rng.range(2200, 3000), this.rng.range(4, 9) * scale, this.rng.range(4, 9) * scale,
        0xc8ccd2, 0x6a7078, 1, 3,
      );
      if (mote) {
        mote.angle = this.rng.range(-Math.PI, Math.PI);
        mote.spin = this.rng.range(-3, 3);
      }
    }

    // Shockwave: a ring that opens fast and thins as it goes.
    const wave = this.spawn('ring', true, x, y, 0, 0, 340, 20 * scale, 250 * scale, p.amberBright, p.amberDim, 0.32, 0.7);
    if (wave && this.reducedMotion) wave.size0 = wave.size1;

    // Smoke, drifting and fading, left where the hull was.
    for (let i = 0; i < this.some(14); i++) {
      const bearing = this.rng.range(-Math.PI, Math.PI);
      const mote = this.spawn(
        'smoke', false, x, y,
        vx * 0.25 + Math.cos(bearing) * this.rng.range(4, 26), vy * 0.25 + Math.sin(bearing) * this.rng.range(4, 26),
        this.rng.range(1400, 2200), this.rng.range(10, 18) * scale, this.rng.range(30, 50) * scale,
        0x262b33, 0x0e1116, 0.34, 1, 1.6,
      );
      if (mote) mote.ageMs = -this.rng.range(80, 260);
    }
  }

  // --- Update and draw ----------------------------------------------------

  update(dtMs: number): void {
    const dt = dtMs / 1000;
    const lit = this.lit.particleChildren;
    const solid = this.solid.particleChildren;
    lit.length = 0;
    solid.length = 0;
    let live = 0;

    for (const mote of this.pool) {
      if (!mote.live) continue;
      mote.ageMs += dtMs;
      if (mote.ageMs < 0) {
        live += 1;
        continue;
      }
      if (mote.ageMs >= mote.lifeMs) {
        mote.live = false;
        continue;
      }
      live += 1;

      mote.x += mote.vx * dt;
      mote.y += mote.vy * dt;
      mote.angle += mote.spin * dt;
      if (mote.drag > 0) {
        const drag = Math.exp(-mote.drag * dt);
        mote.vx *= drag;
        mote.vy *= drag;
      }

      this.pose(mote);
      (mote.additive ? lit : solid).push(mote.sprite);
    }

    this.live = live;
    // The lists were rebuilt by hand: the containers have to be told.
    this.lit.update();
    this.solid.update();
  }

  /** Put a particle's sprite where its state says it is. */
  private pose(mote: Mote): void {
    const t = mote.ageMs / mote.lifeMs;
    const sprite = mote.sprite;
    const texture = sprite.texture;
    // Swelling eases out: fast at first, as a burst is.
    const eased = 1 - (1 - t) * (1 - t);
    const size = (mote.size0 + (mote.size1 - mote.size0) * eased) * PX_PER_UNIT;

    sprite.x = mote.x * PX_PER_UNIT;
    sprite.y = mote.y * PX_PER_UNIT;
    sprite.tint = mote.colour0 === mote.colour1 ? mote.colour0 : mix(mote.colour0, mote.colour1, t);
    sprite.alpha = mote.alpha * Math.pow(1 - t, 1 / mote.hold);

    if (mote.kind === 'spark') {
      // Laid along its way, as long as it is fast, never shorter than wide.
      const speed = Math.hypot(mote.vx, mote.vy);
      const length = Math.max(size * 1.5, speed * SPARK_REACH * PX_PER_UNIT);
      sprite.rotation = Math.atan2(mote.vy, mote.vx);
      sprite.scaleX = length / texture.width;
      sprite.scaleY = size / texture.height;
      // The head is at the streak's right-hand end, which is where it is.
      sprite.anchorX = 0.92;
    } else {
      sprite.rotation = mote.angle;
      sprite.scaleX = size / texture.width;
      sprite.scaleY = size / texture.height;
      sprite.anchorX = 0.5;
    }
  }

  /** Take a particle from the pool and start it; undefined when the pool is spent. */
  private spawn(
    kind: Kind,
    additive: boolean,
    x: number,
    y: number,
    vx: number,
    vy: number,
    lifeMs: number,
    size0: number,
    size1: number,
    colour0: number,
    colour1: number,
    alpha: number,
    hold: number,
    drag = 0,
  ): Mote | undefined {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const index = (this.cursor + i) % MAX_PARTICLES;
      const mote = this.pool[index]!;
      if (mote.live) continue;
      this.cursor = (index + 1) % MAX_PARTICLES;

      mote.live = true;
      mote.kind = kind;
      mote.additive = additive;
      mote.x = x;
      mote.y = y;
      mote.vx = vx;
      mote.vy = vy;
      mote.ageMs = 0;
      mote.lifeMs = Math.max(1, lifeMs);
      mote.size0 = size0;
      mote.size1 = size1;
      mote.angle = kind === 'smoke' ? this.rng.range(-Math.PI, Math.PI) : 0;
      mote.spin = kind === 'smoke' ? this.rng.range(-0.4, 0.4) : 0;
      mote.colour0 = colour0;
      mote.colour1 = colour1;
      mote.alpha = alpha;
      mote.hold = hold;
      mote.drag = drag;
      mote.sprite.texture = this.textureFor(kind);
      return mote;
    }
    // Pool exhausted: drop the effect rather than grow without bound.
    return undefined;
  }

  private textureFor(kind: Kind): Texture {
    switch (kind) {
      case 'glow':
        return this.atlas.glow;
      case 'spark':
        return this.atlas.spark;
      case 'ring':
        return this.atlas.ring;
      case 'smoke':
        return this.atlas.smoke[Math.floor(this.rng.next() * this.atlas.smoke.length)]!;
      case 'debris':
        return this.atlas.debris[Math.floor(this.rng.next() * this.atlas.debris.length)]!;
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
