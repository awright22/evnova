/**
 * The space backdrop.
 *
 * Spec section 4: near-black, with at least three parallax star layers, dust,
 * and a shader nebula per region. Everything here is made once per system and
 * scrolled: two nebula tiles at different depths, three star tiles, and a
 * drift of motes close to the hull that streak with speed, because in empty
 * space nothing else tells a captain how fast they are going.
 *
 * The nebula is a shader, run once into a wrapping tile rather than every
 * frame: fractal noise, warped by itself, cut by dust lanes, in the region's
 * hue and a neighbour of it. It is added over the void at a low level and
 * stays dark and unsaturated, so it never competes with a signal colour. It
 * is never a linear gradient, which is on the avoid list and reads as a web
 * page rather than as space.
 */

import {
  Container,
  GlProgram,
  Graphics,
  Mesh,
  MeshGeometry,
  RenderTexture,
  Shader,
  Texture,
  TilingSprite,
  UniformGroup,
  type Renderer,
} from 'pixi.js';
import { Rng } from '@marque/shared';

import { nebulaFor, palette, rgb } from './palette.ts';

const STAR_TILE = 1024;
const NEBULA_TILE = 1024;

interface LayerSpec {
  readonly count: number;
  readonly parallax: number;
  readonly alpha: number;
  /** Largest radius of a star's soft disc, in pixels. */
  readonly maxRadius: number;
  /** How many of the layer's stars carry a halo, 0..1. */
  readonly halo: number;
}

/** Back to front. Closer layers are fewer, brighter and move more. */
const STAR_LAYERS: readonly LayerSpec[] = [
  { count: 1100, parallax: 0.06, alpha: 0.55, maxRadius: 0.7, halo: 0 },
  { count: 420, parallax: 0.14, alpha: 0.8, maxRadius: 1.1, halo: 0.02 },
  { count: 110, parallax: 0.28, alpha: 1, maxRadius: 1.6, halo: 0.16 },
];

/** Star colours by temperature, from blue-white to orange; mostly white. */
const STAR_TINTS: readonly (readonly [number, number, number, number])[] = [
  [205, 222, 255, 0.22],
  [232, 238, 250, 0.4],
  [255, 246, 228, 0.24],
  [255, 222, 180, 0.1],
  [255, 196, 150, 0.04],
];

/** The two nebula depths: scale on screen, how far it moves, how strong. */
const NEBULA_LAYERS = [
  { scale: 3.2, parallax: 0.03, alpha: 0.9, salt: 'far' },
  { scale: 1.9, parallax: 0.09, alpha: 0.55, salt: 'near' },
] as const;

/** Motes near the hull: how many, and how far the field wraps, in pixels. */
const MOTES = 48;
const MOTE_FIELD = 1400;
/** Seconds of travel a mote's streak covers. */
const MOTE_STREAK = 0.018;

export interface Backdrop {
  readonly view: Container;
  /**
   * Move the backdrop to match the camera. Positions are in pixels at the
   * world's own scale; the velocity is the camera's, in the same pixels a
   * second, for the motes.
   */
  update(
    cameraX: number,
    cameraY: number,
    zoom: number,
    width: number,
    height: number,
    velocityX?: number,
    velocityY?: number,
  ): void;
  destroy(): void;
}

export function createBackdrop(renderer: Renderer, region: string, seed: string, reducedMotion = false): Backdrop {
  const view = new Container();
  view.label = 'backdrop';

  const nebulae = NEBULA_LAYERS.map((spec) => {
    const texture = nebulaTexture(renderer, region, `${seed}:${spec.salt}`);
    const sprite = new TilingSprite({ texture, width: 1, height: 1 });
    // Added over the void: black adds nothing, so the field only ever lifts.
    sprite.blendMode = 'add';
    sprite.alpha = spec.alpha;
    view.addChild(sprite);
    return { sprite, texture, spec };
  });

  const layers: { sprite: TilingSprite; parallax: number }[] = [];
  for (const [index, spec] of STAR_LAYERS.entries()) {
    const sprite = new TilingSprite({
      texture: starTexture(spec, `${seed}:stars:${index}`),
      width: 1,
      height: 1,
    });
    sprite.alpha = spec.alpha;
    sprite.blendMode = 'add';
    view.addChild(sprite);
    layers.push({ sprite, parallax: spec.parallax });
  }

  // Motes: fixed in the world, close to the eye, so they cross the screen at
  // the hull's own speed and a little more.
  const motes = new Graphics();
  motes.blendMode = 'add';
  view.addChild(motes);
  const rng = new Rng(`${seed}:motes`);
  const field = Array.from({ length: MOTES }, () => ({
    x: rng.range(0, MOTE_FIELD),
    y: rng.range(0, MOTE_FIELD),
    depth: rng.range(0.75, 1.5),
    level: rng.range(0.25, 0.7),
  }));
  const moteColour = palette().textSecondary;

  return {
    view,

    update(cameraX, cameraY, zoom, width, height, velocityX = 0, velocityY = 0): void {
      // The backdrop is drawn in screen space and scrolled, so it never has to
      // move a sprite per star.
      for (const { sprite, spec } of nebulae) {
        sprite.width = width;
        sprite.height = height;
        sprite.tileScale.set(spec.scale * zoom);
        sprite.tilePosition.set(
          width / 2 - cameraX * spec.parallax * zoom,
          height / 2 - cameraY * spec.parallax * zoom,
        );
      }

      for (const layer of layers) {
        layer.sprite.width = width;
        layer.sprite.height = height;
        layer.sprite.tileScale.set(zoom);
        layer.sprite.tilePosition.set(
          -cameraX * layer.parallax * zoom,
          -cameraY * layer.parallax * zoom,
        );
      }

      motes.clear();
      const speed = Math.hypot(velocityX, velocityY);
      for (const mote of field) {
        const wrap = (value: number, span: number): number => ((value % span) + span) % span;
        const x = wrap(mote.x - cameraX * mote.depth, MOTE_FIELD) * zoom - (MOTE_FIELD * zoom - width) / 2;
        const y = wrap(mote.y - cameraY * mote.depth, MOTE_FIELD) * zoom - (MOTE_FIELD * zoom - height) / 2;
        if (x < -40 || y < -40 || x > width + 40 || y > height + 40) continue;
        // A point at rest; a streak along the way the world is going past,
        // which is a movement and so is held to a point under reduced motion.
        const reach = reducedMotion ? 0 : MOTE_STREAK * mote.depth * zoom;
        const dx = velocityX * reach;
        const dy = velocityY * reach;
        if (speed * reach < 1.5) {
          motes.rect(x - 0.5, y - 0.5, 1, 1).fill({ color: moteColour, alpha: mote.level * 0.7 });
        } else {
          motes
            .moveTo(x, y)
            .lineTo(x + dx, y + dy)
            .stroke({ width: 1, color: moteColour, alpha: mote.level * 0.4 });
        }
      }
    },

    destroy(): void {
      for (const { texture } of nebulae) texture.destroy(true);
      for (const layer of layers) layer.sprite.texture.destroy(true);
      view.destroy({ children: true });
    },
  };
}

/** A wrapping tile of stars, drawn once into a canvas: soft discs, not squares. */
function starTexture(spec: LayerSpec, seed: string): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = STAR_TILE;
  canvas.height = STAR_TILE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');

  const rng = new Rng(seed);

  const pickTint = (): readonly [number, number, number] => {
    let roll = rng.next();
    for (const [r, g, b, share] of STAR_TINTS) {
      if (roll < share) return [r, g, b];
      roll -= share;
    }
    return [232, 238, 250];
  };

  /** Draw at a position and at its wrapped twins, so the tile has no seam. */
  const wrapped = (x: number, y: number, reach: number, draw: (x: number, y: number) => void): void => {
    const across = x < reach ? [0, STAR_TILE] : x > STAR_TILE - reach ? [0, -STAR_TILE] : [0];
    const down = y < reach ? [0, STAR_TILE] : y > STAR_TILE - reach ? [0, -STAR_TILE] : [0];
    for (const ox of across) for (const oy of down) draw(x + ox, y + oy);
  };

  for (let i = 0; i < spec.count; i++) {
    const x = rng.range(0, STAR_TILE);
    const y = rng.range(0, STAR_TILE);
    // Most stars are faint: brightness falls off steeply, as it does.
    const brightness = 0.25 + 0.75 * Math.pow(rng.next(), 2.6);
    const radius = 0.45 + (spec.maxRadius - 0.45) * brightness;
    const [r, g, b] = pickTint();
    const haloed = rng.next() < spec.halo;

    wrapped(x, y, haloed ? 14 : 3, (px, py) => {
      const disc = ctx.createRadialGradient(px, py, 0, px, py, radius * 1.8);
      disc.addColorStop(0, `rgba(${r},${g},${b},${brightness})`);
      disc.addColorStop(0.45, `rgba(${r},${g},${b},${brightness * 0.55})`);
      disc.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = disc;
      ctx.fillRect(px - radius * 2, py - radius * 2, radius * 4, radius * 4);

      if (haloed) {
        // The few bright ones: a wide faint glow and four short spikes.
        const glow = ctx.createRadialGradient(px, py, 0, px, py, 11);
        glow.addColorStop(0, `rgba(${r},${g},${b},0.22)`);
        glow.addColorStop(0.3, `rgba(${r},${g},${b},0.07)`);
        glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = glow;
        ctx.fillRect(px - 12, py - 12, 24, 24);
        const spike = ctx.createLinearGradient(px - 7, py, px + 7, py);
        spike.addColorStop(0, `rgba(${r},${g},${b},0)`);
        spike.addColorStop(0.5, `rgba(${r},${g},${b},0.5)`);
        spike.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = spike;
        ctx.fillRect(px - 7, py - 0.5, 14, 1);
        const rise = ctx.createLinearGradient(px, py - 7, px, py + 7);
        rise.addColorStop(0, `rgba(${r},${g},${b},0)`);
        rise.addColorStop(0.5, `rgba(${r},${g},${b},0.5)`);
        rise.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = rise;
        ctx.fillRect(px - 0.5, py - 7, 1, 14);
      }
    });
  }

  return Texture.from(canvas);
}

const NEBULA_VERTEX = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}
`;

const NEBULA_FRAGMENT = /* glsl */ `
precision highp float;

in vec2 vUV;
out vec4 finalColor;

uniform vec3 uHue;
uniform vec3 uPartner;
uniform vec2 uSeed;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Value noise on a lattice that wraps every \`period\` cells, so the tile it
// is drawn into has no seam.
float vnoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(mod(i, period));
  float b = hash12(mod(i + vec2(1.0, 0.0), period));
  float c = hash12(mod(i + vec2(0.0, 1.0), period));
  float d = hash12(mod(i + vec2(1.0, 1.0), period));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, float period, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= octaves) break;
    sum += amp * vnoise(p + uSeed * float(i + 1), period);
    norm += amp;
    p *= 2.0;
    period *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}

void main() {
  const float CELLS = 4.0;
  vec2 p = vUV * CELLS;

  // Warped by itself, twice: the first pass gives it flow, the second folds.
  vec2 w1 = vec2(fbm(p + 1.7, CELLS, 4), fbm(p + 8.3, CELLS, 4)) - 0.5;
  vec2 w2 = vec2(fbm(p + w1 * 2.2 + 4.1, CELLS, 4), fbm(p + w1 * 2.2 + 12.9, CELLS, 4)) - 0.5;
  float density = fbm(p + w2 * 2.6, CELLS, 7);

  // Mostly empty, with a few dense reaches; and lanes of dust cut through.
  float cloud = smoothstep(0.44, 0.8, density);
  float lane = smoothstep(0.5, 0.68, fbm(p * 2.0 + w1 * 1.4 + 21.0, CELLS * 2.0, 5));
  cloud *= 1.0 - lane * 0.75;

  float which = fbm(p * 0.5 + w1 + 31.0, CELLS * 0.5, 3);
  vec3 hue = mix(uHue, uPartner, smoothstep(0.35, 0.7, which));
  // Brighter in the folds, where the gas is thick.
  float core = smoothstep(0.62, 0.92, density) * (1.0 - lane);
  vec3 rgb = hue * (cloud * 0.2 + core * 0.16);

  finalColor = vec4(rgb, 1.0);
}
`;

let nebulaProgram: GlProgram | undefined;

/**
 * A wrapping nebula tile for a region, run once through the shader.
 */
function nebulaTexture(renderer: Renderer, region: string, seed: string): Texture {
  nebulaProgram ??= GlProgram.from({ vertex: NEBULA_VERTEX, fragment: NEBULA_FRAGMENT, name: 'marque-nebula' });

  const [hr, hg, hb] = rgb(nebulaFor(region));
  const hue = [hr / 255, hg / 255, hb / 255] as const;
  // A neighbour of the hue: the same three channels turned one place and
  // pulled most of the way back, so a field has two tones and one character.
  const partner = [
    hue[0] * 0.65 + hue[1] * 0.8 * 0.35,
    hue[1] * 0.65 + hue[2] * 0.8 * 0.35,
    hue[2] * 0.65 + hue[0] * 0.8 * 0.35,
  ];
  const rng = new Rng(`${seed}:nebula`);

  const geometry = new MeshGeometry({
    positions: new Float32Array([0, 0, NEBULA_TILE, 0, NEBULA_TILE, NEBULA_TILE, 0, NEBULA_TILE]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  const uniforms = new UniformGroup({
    uHue: { value: new Float32Array(hue), type: 'vec3<f32>' },
    uPartner: { value: new Float32Array(partner), type: 'vec3<f32>' },
    // Whole cells, so the offset moves the field without breaking its wrap.
    uSeed: { value: new Float32Array([rng.int(1, 60), rng.int(1, 60)]), type: 'vec2<f32>' },
  });
  const shader = new Shader({ glProgram: nebulaProgram, resources: { nebula: uniforms } });
  const mesh = new Mesh({ geometry, shader });

  const target = RenderTexture.create({ width: NEBULA_TILE, height: NEBULA_TILE, resolution: 1, antialias: false });
  renderer.render({ container: mesh, target, clear: true, clearColor: [0, 0, 0, 1] });
  // A style changed after the texture has been drawn into has to say so:
  // the sampler was already made, clamped, and a tile that clamps smears its
  // last row and column across the whole sky.
  target.source.style.addressMode = 'repeat';
  target.source.style.scaleMode = 'linear';
  target.source.style.update();

  mesh.destroy();
  geometry.destroy();
  shader.destroy();
  return target;
}
