/**
 * The system's star.
 *
 * Generated into a canvas once per system, never a photograph. The worlds
 * that berths stand on are in `world/`.
 */

import { Texture } from 'pixi.js';

import { palette, parseHex, rgb } from './palette.ts';

/** The system star: a hot core, a corona falloff and a faint bloom. */
export function starTexture(options: {
  diameterPx: number;
  colour: string;
  coronaColour: string;
}): Texture {
  const size = Math.max(64, Math.round(options.diameterPx));
  // The corona extends past the disc, but every pixel of it is additively
  // blended every frame, so the halo is kept tight rather than generous.
  const pad = Math.round(size * 0.45);
  const canvas = document.createElement('canvas');
  canvas.width = size + pad * 2;
  canvas.height = size + pad * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');

  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const core = options.colour;
  const corona = options.coronaColour;

  // Corona: a radial falloff, additive over space.
  const glow = ctx.createRadialGradient(cx, cy, size * 0.42, cx, cy, size * 0.5 + pad);
  glow.addColorStop(0, hexToRgba(corona, 0.55));
  glow.addColorStop(0.25, hexToRgba(corona, 0.18));
  glow.addColorStop(0.6, hexToRgba(corona, 0.05));
  glow.addColorStop(1, hexToRgba(corona, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Disc, with a slightly hotter centre.
  const disc = ctx.createRadialGradient(cx, cy, 0, cx, cy, size / 2);
  disc.addColorStop(0, '#ffffff');
  disc.addColorStop(0.55, core);
  disc.addColorStop(1, corona);
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fill();

  return Texture.from(canvas);
}

function hexToRgba(hex: string, alpha: number): string {
  const value = parseHex(hex) ?? palette().amber;
  const [r, g, b] = rgb(value);
  return `rgba(${r},${g},${b},${alpha})`;
}
