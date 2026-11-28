/**
 * Worlds: the bodies berths stand on, drawn once and kept.
 *
 * A berth's world is described by data — its kind, its two colours, how much
 * of its night side is lit — and by a seed on its id, which settles the rest:
 * where in the noise it sits, which way its axis leans, how far round it has
 * turned. `worldLook` is that description made concrete, and it is pure, so
 * the same berth is the same world on every client and after every restart.
 *
 * The shader (`worldShader.ts`) is expensive per pixel and a world does not
 * change, so it is run once into a texture here and drawn as a sprite from
 * then on. A sphere seen from above the orbital plane would be seen pole-on,
 * with a gas giant's bands as rings round a centre; the axis is leaned well
 * over toward the screen instead, which is a liberty and reads as a planet.
 */

import {
  GlProgram,
  Mesh,
  MeshGeometry,
  RenderTexture,
  Shader,
  UniformGroup,
  type Renderer,
  type Texture,
} from 'pixi.js';
import { Rng, type WorldDef } from '@marque/shared';

import { parseHex, rgb } from '../palette.ts';
import { WORLD_FRAGMENT, WORLD_VERTEX } from './worldShader.ts';

const KIND_INDEX: Record<WorldDef['kind'], number> = { terra: 0, arid: 1, ice: 2, gas: 3, moon: 4 };

/** How far the quad stands out from the disc, in body radii. */
const EXTENT_BARE = 1.24;
const EXTENT_RINGED = 1.62;

export interface WorldLook {
  readonly kind: WorldDef['kind'];
  readonly lights: number;
  readonly ring: boolean;
  readonly surface: readonly [number, number, number];
  readonly accent: readonly [number, number, number];
  /** Where in the noise this world sits. */
  readonly seed: readonly [number, number, number];
  /** View space to the world's own frame, spin included; column-major. */
  readonly frame: Float32Array;
  /** Sea level for a terra, band count for a gas giant. */
  readonly aux: number;
  readonly ringTurn: number;
  /** Quad half-size in body radii. */
  readonly extent: number;
}

const unit = (hex: string, fallback: number): [number, number, number] => {
  const [r, g, b] = rgb(parseHex(hex) ?? fallback);
  return [r / 255, g / 255, b / 255];
};

/**
 * A world's look, from its data and a seed. Pure: no clock, no renderer.
 */
export function worldLook(
  seed: string,
  world: WorldDef,
  surfaceColour: string,
  accentColour: string,
): WorldLook {
  const rng = new Rng(`world:${seed}`);
  const noiseAt: [number, number, number] = [rng.range(0, 90), rng.range(0, 90), rng.range(0, 90)];

  // The axis: leaned 55–80° away from the viewer, toward any side.
  const azimuth = rng.range(-Math.PI, Math.PI);
  const tilt = (rng.range(55, 80) * Math.PI) / 180;
  const spin = rng.range(-Math.PI, Math.PI);
  const axis = [Math.sin(tilt) * Math.cos(azimuth), Math.sin(tilt) * Math.sin(azimuth), Math.cos(tilt)] as const;
  // The world's frame in view space: y is the axis, x lies in the screen.
  const xLength = Math.hypot(axis[1], axis[0]) || 1;
  const xAxis = [-axis[1] / xLength, axis[0] / xLength, 0] as const;
  const zAxis = [
    xAxis[1] * axis[2] - xAxis[2] * axis[1],
    xAxis[2] * axis[0] - xAxis[0] * axis[2],
    xAxis[0] * axis[1] - xAxis[1] * axis[0],
  ] as const;
  // Rows are the frame's axes; then turned about its own y by `spin`.
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  const rows = [
    [c * xAxis[0] + s * zAxis[0], c * xAxis[1] + s * zAxis[1], c * xAxis[2] + s * zAxis[2]],
    [axis[0], axis[1], axis[2]],
    [-s * xAxis[0] + c * zAxis[0], -s * xAxis[1] + c * zAxis[1], -s * xAxis[2] + c * zAxis[2]],
  ];
  const frame = new Float32Array([
    rows[0]![0]!, rows[1]![0]!, rows[2]![0]!,
    rows[0]![1]!, rows[1]![1]!, rows[2]![1]!,
    rows[0]![2]!, rows[1]![2]!, rows[2]![2]!,
  ]);

  const aux = world.kind === 'gas' ? rng.range(9, 14) : rng.range(0.5, 0.56);
  const ring = world.ring === true;

  return {
    kind: world.kind,
    lights: world.lights,
    ring,
    surface: unit(surfaceColour, 0x8fa2b8),
    accent: unit(accentColour, 0x5e86b8),
    seed: noiseAt,
    frame,
    aux,
    ringTurn: rng.range(-0.5, 0.5),
    extent: ring ? EXTENT_RINGED : EXTENT_BARE,
  };
}

let program: GlProgram | undefined;
function worldProgram(): GlProgram {
  program ??= GlProgram.from({ vertex: WORLD_VERTEX, fragment: WORLD_FRAGMENT, name: 'marque-world' });
  return program;
}

export interface WorldLight {
  /** Direction from the world to its star, in the plane, radians. */
  readonly angle: number;
  /** How far the star stands toward the viewer: 0 lights exactly half the disc. */
  readonly lift: number;
  /** The star's light, 0..1 RGB. */
  readonly colour: readonly [number, number, number];
}

/** A part of a world to look at, in body radii from its centre. */
export interface WorldWindow {
  readonly cx: number;
  readonly cy: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/**
 * A mesh that draws a world through the shader into a rectangle `widthPx` by
 * `heightPx`, with its origin at the rectangle's centre. With no window it
 * shows the whole disc and its margin; with one, whatever stretch of the body
 * the window names.
 */
export function createWorldMesh(
  look: WorldLook,
  light: WorldLight,
  widthPx: number,
  heightPx: number,
  window: WorldWindow = { cx: 0, cy: 0, halfWidth: look.extent, halfHeight: look.extent },
): Mesh<MeshGeometry, Shader> {
  const hw = widthPx / 2;
  const hh = heightPx / 2;
  const geometry = new MeshGeometry({
    positions: new Float32Array([-hw, -hh, hw, -hh, hw, hh, -hw, hh]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });

  const flat = Math.cos(Math.atan(light.lift));
  const uniforms = new UniformGroup({
    uWindow: {
      value: new Float32Array([window.cx, window.cy, window.halfWidth, window.halfHeight]),
      type: 'vec4<f32>',
    },
    uLight: {
      value: new Float32Array([Math.cos(light.angle) * flat, Math.sin(light.angle) * flat, Math.sin(Math.atan(light.lift))]),
      type: 'vec3<f32>',
    },
    uSun: { value: new Float32Array(light.colour), type: 'vec3<f32>' },
    uSurface: { value: new Float32Array(look.surface), type: 'vec3<f32>' },
    uAccent: { value: new Float32Array(look.accent), type: 'vec3<f32>' },
    uShape: {
      value: new Float32Array([KIND_INDEX[look.kind], look.lights, look.ring ? 1 : 0, look.aux]),
      type: 'vec4<f32>',
    },
    uSeed: { value: new Float32Array(look.seed), type: 'vec3<f32>' },
    uFrame: { value: look.frame, type: 'mat3x3<f32>' },
    uRingTurn: { value: look.ringTurn, type: 'f32' },
    uPx: { value: (window.halfWidth * 2) / widthPx, type: 'f32' },
  });

  const shader = new Shader({ glProgram: worldProgram(), resources: { world: uniforms } });
  return new Mesh({ geometry, shader });
}

/** Let go of a mesh made by `createWorldMesh`, with what it owns. */
export function destroyWorldMesh(mesh: Mesh<MeshGeometry, Shader>): void {
  const geometry = mesh.geometry;
  const shader = mesh.shader;
  mesh.destroy();
  geometry.destroy();
  shader?.destroy();
}

export interface BakedWorld {
  readonly texture: Texture;
  /** Texture pixels from the centre to the disc's edge. */
  readonly radiusPx: number;
  destroy(): void;
}

/** The largest a world's disc is baked, in pixels of radius. */
const MAX_RADIUS_PX = 560;

/**
 * Draw a world once into a texture.
 *
 * `radiusPx` is how large its disc will be shown at most, in device pixels;
 * it is capped, because a berth filling a 4K screen does not need a pixel of
 * texture for each pixel of glass to read as a planet.
 */
export function bakeWorld(renderer: Renderer, look: WorldLook, light: WorldLight, radiusPx: number): BakedWorld {
  const radius = Math.max(48, Math.min(MAX_RADIUS_PX, Math.round(radiusPx)));
  const size = Math.ceil(radius * look.extent * 2);
  const mesh = createWorldMesh(look, light, size, size);
  mesh.position.set(size / 2, size / 2);

  const target = RenderTexture.create({ width: size, height: size, resolution: 1, antialias: false });
  renderer.render({ container: mesh, target, clear: true, clearColor: [0, 0, 0, 0] });
  target.source.style.scaleMode = 'linear';
  target.source.style.update();

  destroyWorldMesh(mesh);

  return {
    texture: target,
    radiusPx: radius,
    destroy: () => target.destroy(true),
  };
}
