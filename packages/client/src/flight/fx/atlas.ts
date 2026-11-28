/**
 * The effects atlas: every particle texture, drawn in code into one canvas.
 *
 * Spec section 4 asks for additive particles with real textures, not plain
 * circles. These are the textures: a soft glow, a streak for sparks, puffs of
 * smoke, a ring, chunks of debris, an engine flame, a scorch mark and a cargo
 * canister. They are all white or grey and are tinted where they are used, so
 * one small sheet serves every colour of every effect — and they share one
 * sheet so that a ParticleContainer, which draws from a single texture, can
 * draw all of them in one call.
 *
 * Drawn rather than loaded: nothing here comes from a file, so there is
 * nothing to license and nothing to fetch.
 */

import { Rectangle, Texture } from 'pixi.js';
import { Rng } from '@marque/shared';

const SHEET_WIDTH = 512;
const SHEET_HEIGHT = 384;
/** Clear pixels round each sprite, so a neighbour never bleeds in when scaled. */
const GUTTER = 3;

export interface FxAtlas {
  readonly glow: Texture;
  readonly spark: Texture;
  readonly smoke: readonly Texture[];
  readonly ring: Texture;
  readonly debris: readonly Texture[];
  readonly flame: Texture;
  readonly scorch: readonly Texture[];
  readonly canister: Texture;
  /** A crescent: the stretch of a shield that flares where it is struck. */
  readonly arc: Texture;
}

type Shade = (u: number, v: number) => readonly [number, number];

let cached: FxAtlas | undefined;

/** The atlas, drawn on first use and kept for the life of the page. */
export function fxAtlas(): FxAtlas {
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = SHEET_WIDTH;
  canvas.height = SHEET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2D context to draw the effects atlas with');

  const base = Texture.from(canvas);
  let cursorX = GUTTER;
  let cursorY = GUTTER;
  let rowHeight = 0;

  /**
   * Draw one sprite from a function of position: `shade(u, v)` for u, v in
   * -1..1 across it returns [grey 0..1, alpha 0..1].
   */
  const draw = (width: number, height: number, shade: Shade): Texture => {
    if (cursorX + width + GUTTER > SHEET_WIDTH) {
      cursorX = GUTTER;
      cursorY += rowHeight + GUTTER;
      rowHeight = 0;
    }
    if (cursorY + height + GUTTER > SHEET_HEIGHT) throw new Error('the effects atlas is full');

    const image = ctx.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const u = ((x + 0.5) / width) * 2 - 1;
        const v = ((y + 0.5) / height) * 2 - 1;
        const [grey, alpha] = shade(u, v);
        const i = (y * width + x) * 4;
        const level = Math.round(Math.min(1, Math.max(0, grey)) * 255);
        image.data[i] = level;
        image.data[i + 1] = level;
        image.data[i + 2] = level;
        image.data[i + 3] = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
      }
    }
    ctx.putImageData(image, cursorX, cursorY);
    const texture = new Texture({ source: base.source, frame: new Rectangle(cursorX, cursorY, width, height) });
    cursorX += width + GUTTER;
    rowHeight = Math.max(rowHeight, height);
    return texture;
  };

  const rng = new Rng('fx-atlas');
  const noise = (size: number): ((u: number, v: number) => number) => {
    const field = Array.from({ length: size * size }, () => rng.next());
    return (u, v) => {
      const fx = (((u * 0.5 + 0.5) * size) % size + size) % size;
      const fy = (((v * 0.5 + 0.5) * size) % size + size) % size;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const at = (x: number, y: number): number => field[(y % size) * size + (x % size)]!;
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      return top + (bottom - top) * sy;
    };
  };

  // A soft point of light: a hot centre and a long, even falloff.
  const glow = draw(64, 64, (u, v) => {
    const r = Math.hypot(u, v);
    const body = Math.exp(-r * r * 5.5);
    const core = Math.exp(-r * r * 40);
    return [1, Math.max(0, body * 0.75 + core * 0.5 - 0.004) * (r < 1 ? 1 : 0)];
  });

  // A streak: bright at its head, on the right, and thinning to nothing aft.
  const spark = draw(64, 12, (u, v) => {
    const along = u * 0.5 + 0.5;
    const width = 0.2 + 0.5 * along;
    const across = Math.exp(-((v / width) ** 2) * 2.4);
    const head = Math.exp(-(((along - 0.92) / 0.09) ** 2));
    return [1, across * (Math.pow(along, 1.6) * 0.8 + head * 0.6) * (along < 0.99 ? 1 : 0.4)];
  });

  // Puffs: a round body with a broken edge, each cut from different noise.
  const smoke = [0, 1, 2].map(() => {
    const coarse = noise(5);
    const fine = noise(11);
    return draw(96, 96, (u, v) => {
      const r = Math.hypot(u, v);
      const n = coarse(u, v) * 0.65 + fine(u, v) * 0.35;
      const edge = 0.62 + n * 0.5;
      const body = Math.max(0, 1 - r / edge);
      return [0.75 + n * 0.25, Math.min(1, body * 1.8) * (0.55 + n * 0.45)];
    });
  });

  // A ring, soft either side of its line.
  const ring = draw(128, 128, (u, v) => {
    const r = Math.hypot(u, v);
    return [1, Math.exp(-(((r - 0.86) / 0.028) ** 2)) + Math.exp(-(((r - 0.86) / 0.09) ** 2)) * 0.12];
  });

  // Debris: plate torn from a hull. Lit on the upper left, as a chunk of
  // metal tumbling is from wherever the light happens to be.
  const debris = [0, 1, 2, 3].map(() => {
    const count = 5 + rng.int(0, 2);
    const corners = Array.from({ length: count }, (_, index) => {
      const bearing = (index / count) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const reach = rng.range(0.5, 0.92);
      return [Math.cos(bearing) * reach, Math.sin(bearing) * reach] as const;
    });
    const grain = noise(6);
    return draw(32, 32, (u, v) => {
      // Inside the polygon: the same side of every edge.
      let inside = true;
      let nearest = Infinity;
      for (let i = 0; i < corners.length; i++) {
        const [ax, ay] = corners[i]!;
        const [bx, by] = corners[(i + 1) % corners.length]!;
        const cross = (bx - ax) * (v - ay) - (by - ay) * (u - ax);
        if (cross < 0) inside = false;
        nearest = Math.min(nearest, Math.abs(cross) / Math.hypot(bx - ax, by - ay));
      }
      if (!inside) return [0, 0];
      const lit = 0.42 + 0.25 * (-(u + v) * 0.5) + grain(u, v) * 0.16;
      const rim = nearest < 0.12 ? (-(u + v) > 0 ? 0.25 : -0.18) : 0;
      return [lit + rim, Math.min(1, nearest * 14)];
    });
  });

  // An engine's flame: out of the nozzle on the left, tapering to the right.
  const flame = draw(128, 40, (u, v) => {
    const along = u * 0.5 + 0.5;
    const half = 0.92 * Math.pow(1 - along, 0.55) * (0.55 + 0.45 * Math.min(1, along * 9));
    if (half <= 0.001) return [1, 0];
    const across = Math.exp(-((v / half) ** 2) * 2.2);
    const reach = Math.pow(1 - along, 1.25);
    return [1, across * reach * (Math.abs(v) < half * 1.6 ? 1 : 0)];
  });

  // Scorch: soot laid on plating, darker in the middle and ragged at the edge.
  const scorch = [0, 1].map(() => {
    const coarse = noise(4);
    const fine = noise(9);
    return draw(64, 64, (u, v) => {
      const r = Math.hypot(u, v);
      const n = coarse(u, v) * 0.6 + fine(u, v) * 0.4;
      const edge = 0.55 + n * 0.55;
      return [0.04, Math.min(1, Math.max(0, 1 - r / edge) * 2.2) * (0.6 + n * 0.4)];
    });
  });

  // A cargo canister: a ribbed box, lit on the upper left.
  const canister = draw(28, 20, (u, v) => {
    const edgeU = 1 - Math.abs(u);
    const edgeV = 1 - Math.abs(v);
    if (edgeU < 0.06 || edgeV < 0.1) return [0, 0];
    const rib = Math.abs(((u * 0.5 + 0.5) * 5) % 1 - 0.5) < 0.12 ? -0.1 : 0;
    const bevel = edgeU < 0.18 || edgeV < 0.26 ? (u + v < 0 ? 0.2 : -0.2) : 0;
    return [0.52 + rib + bevel - (u + v) * 0.06, 1];
  });

  // A crescent, opening to the left: bright in the middle of its sweep and
  // gone at the ends, thin as a membrane.
  const arc = draw(64, 128, (u, v) => {
    // A circle of radius 1 centred a little off the sprite's left edge.
    const cx = -1.55;
    const r = Math.hypot(u - cx, v * 1.9);
    const bearing = Math.atan2(v * 1.9, u - cx);
    const sweep = Math.exp(-((bearing / 0.5) ** 2));
    const line = Math.exp(-(((r - 2.2) / 0.05) ** 2)) + Math.exp(-(((r - 2.2) / 0.2) ** 2)) * 0.3 * (r < 2.2 ? 1 : 0.3);
    return [1, line * sweep];
  });

  base.source.update();
  cached = { glow, spark, smoke, ring, debris, flame, scorch, canister, arc };
  return cached;
}
