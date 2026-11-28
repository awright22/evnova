/**
 * A belt's rock, drawn once and kept.
 *
 * The outline is the simulation's (`rock.ts`): the same eleven radii a rig's
 * beam is tested against. The shader fills it with a lit lump, and it is
 * baked into a small texture because a rock neither turns nor moves and its
 * star is always in the same place. Wear is not baked: a worked rock is the
 * same texture drawn smaller and duller, so the bake is good for its life.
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
import { Rng } from '@marque/shared';

import type { RockShape } from '../rock.ts';
import { ROCK_FRAGMENT } from './rockShader.ts';
import { WORLD_VERTEX } from './worldShader.ts';

/** How far the quad stands out from the nominal radius: the lumpiest point and a margin. */
const EXTENT = 1.36;

type Rgb = readonly [number, number, number];

/** What a belt is made of, as far as the eye is concerned. */
const STUFF: Record<string, { tone: Rgb; vein: Rgb; glint: number }> = {
  ore: { tone: [0.3, 0.29, 0.28], vein: [0.44, 0.27, 0.17], glint: 0.12 },
  ice: { tone: [0.5, 0.55, 0.6], vein: [0.72, 0.82, 0.9], glint: 0.7 },
};
const PLAIN = { tone: [0.34, 0.35, 0.37] as Rgb, vein: [0.25, 0.26, 0.28] as Rgb, glint: 0.1 };

let program: GlProgram | undefined;
function rockProgram(): GlProgram {
  program ??= GlProgram.from({ vertex: WORLD_VERTEX, fragment: ROCK_FRAGMENT, name: 'marque-rock' });
  return program;
}

export interface BakedRock {
  readonly texture: Texture;
  /** Texture pixels to one world unit. */
  readonly pxPerUnit: number;
  destroy(): void;
}

/**
 * Bake one rock.
 *
 * `radius` is the rock's nominal radius in world units and `pxPerUnit` how
 * many device pixels a unit is drawn at, at most.
 */
export function bakeRock(
  renderer: Renderer,
  shape: RockShape,
  seed: number,
  radius: number,
  commodity: string,
  sun: Rgb,
  pxPerUnit: number,
): BakedRock {
  const radiusPx = Math.max(24, Math.min(160, Math.round(radius * pxPerUnit)));
  const half = radiusPx * EXTENT;
  const size = Math.ceil(half * 2);
  const stuff = STUFF[commodity] ?? PLAIN;
  const rng = new Rng(`rock-art:${seed}`);

  const geometry = new MeshGeometry({
    positions: new Float32Array([-half, -half, half, -half, half, half, -half, half]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  const relative = shape.radii.map((r) => r / radius);
  const flat = Math.cos(Math.atan(0.55));
  const uniforms = new UniformGroup({
    uWindow: { value: new Float32Array([0, 0, EXTENT, EXTENT]), type: 'vec4<f32>' },
    uLight: {
      value: new Float32Array([
        Math.cos(shape.lightAngle) * flat,
        Math.sin(shape.lightAngle) * flat,
        Math.sin(Math.atan(0.55)),
      ]),
      type: 'vec3<f32>',
    },
    uSun: { value: new Float32Array(sun), type: 'vec3<f32>' },
    uTone: { value: new Float32Array(stuff.tone), type: 'vec3<f32>' },
    uVein: { value: new Float32Array(stuff.vein), type: 'vec3<f32>' },
    uSeed: { value: new Float32Array([rng.range(0, 60), rng.range(0, 60), rng.range(0, 60)]), type: 'vec3<f32>' },
    uR0: { value: new Float32Array(relative.slice(0, 4)), type: 'vec4<f32>' },
    uR1: { value: new Float32Array(relative.slice(4, 8)), type: 'vec4<f32>' },
    uR2: { value: new Float32Array([...relative.slice(8, 11), 1]), type: 'vec4<f32>' },
    uGlint: { value: stuff.glint, type: 'f32' },
    uPx: { value: 1 / radiusPx, type: 'f32' },
  });
  const shader = new Shader({ glProgram: rockProgram(), resources: { rock: uniforms } });
  const mesh = new Mesh({ geometry, shader });
  mesh.position.set(size / 2, size / 2);

  const target = RenderTexture.create({ width: size, height: size, resolution: 1, antialias: false });
  renderer.render({ container: mesh, target, clear: true, clearColor: [0, 0, 0, 0] });
  target.source.style.scaleMode = 'linear';
  target.source.style.update();

  mesh.destroy();
  geometry.destroy();
  shader.destroy();

  return { texture: target, pxPerUnit: radiusPx / radius, destroy: () => target.destroy(true) };
}
