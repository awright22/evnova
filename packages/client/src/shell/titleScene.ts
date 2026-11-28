/**
 * The title's picture.
 *
 * The Bourse's world from a way off, in the Home Roads' sky, with a convoy
 * crossing in front of it under burn: a company freighter and two captains
 * sailing with it. Everything in it is the game's own — the same sky, the
 * same world shader, the same lit hulls the flight view draws — so the first
 * thing anybody sees is a thing they will fly past ten minutes later, and not
 * a painting of it.
 *
 * Drawn in three layers on the page's offscreen renderer, each handed back as
 * a canvas, so the page can let them drift at different rates. The convoy
 * waits on the hull bakery and arrives last.
 */

import { Container, Rectangle, Sprite } from 'pixi.js';
import { content, type Blueprint } from '@marque/shared';

import { createBackdrop } from '../flight/backdrop.ts';
import { PX_PER_UNIT } from '../flight/camera.ts';
import { fxAtlas } from '../flight/fx/atlas.ts';
import { hullBakery } from '../flight/hull/bakery.ts';
import {
  hullArtOf,
  lookOf,
  sceneLightOf,
  type Allegiance,
} from '../flight/hull/hullArt.ts';
import { createLitHull } from '../flight/hull/litHull.ts';
import { offscreenRenderer } from '../flight/offscreen.ts';
import { mix, palette } from '../flight/palette.ts';
import { createWorldMesh, destroyWorldMesh, worldLook } from '../flight/world/world.ts';

/** The system and berth the picture is of: where every captain starts. */
const SYSTEM = 'parity';
const BERTH = 'the-bourse';

/** From the world toward its star: up and to the left, off the page. */
const STAR_ANGLE = (-142 * Math.PI) / 180;
const STAR_LIFT = 0.32;

/** The world's disc: where its centre sits and how large, against the page. */
const WORLD_X = 0.74;
const WORLD_Y = 0.56;
const WORLD_RADIUS = 0.4;

/** The convoy's heading: up and to the right, across the face of the world. */
const HEADING = (-24 * Math.PI) / 180;
/** Page heights to a hull cell. */
const CELL = 1 / 46;
/** How hard the convoy is burning, 0..1. */
const BURN = 0.8;

/** The widest a layer is drawn, in pixels; the picture is soft, and scales. */
const MAX_WIDTH_PX = 2200;

/** How long to wait on the bakery before going without a hull, in milliseconds. */
const BAKE_WAIT_MS = 8000;
const BAKE_POLL_MS = 120;

interface Berth {
  readonly draught: string;
  readonly dress: (blueprint: Blueprint) => Allegiance;
  /** Where on the page, as fractions of its width and height. */
  readonly x: number;
  readonly y: number;
}

const CONVOY: readonly Berth[] = [
  { draught: 'fair-wear-and-tear', dress: () => ({ kind: 'company', charter: 'kessler' }), x: 0.53, y: 0.6 },
  { draught: 'close-order', dress: (bp) => ({ kind: 'captain', paint: bp.paint }), x: 0.44, y: 0.79 },
  { draught: 'prudent-return', dress: (bp) => ({ kind: 'captain', paint: bp.paint }), x: 0.615, y: 0.83 },
];

function resolutionFor(width: number, density: number): number {
  return Math.min(density, MAX_WIDTH_PX / width);
}

function home(): { system: NonNullable<ReturnType<ReturnType<typeof content>['systems']['get']>> } {
  const system = content().systems.get(SYSTEM);
  if (!system) throw new Error(`no system "${SYSTEM}" to draw the title in`);
  return { system };
}

/** The sky: the Home Roads' nebula and stars, as the flight view draws them. */
export async function drawTitleSky(width: number, height: number, density: number): Promise<HTMLCanvasElement> {
  const { system } = home();
  const renderer = await offscreenRenderer();
  const stage = new Container();
  const backdrop = createBackdrop(renderer, system.region, 'title', true);
  backdrop.update(0, 0, 1, width, height);
  stage.addChild(backdrop.view);
  const canvas = renderer.extract.canvas({
    target: stage,
    frame: new Rectangle(0, 0, width, height),
    resolution: resolutionFor(width, density),
    clearColor: palette().void,
  }) as HTMLCanvasElement;
  backdrop.destroy();
  stage.destroy();
  return canvas;
}

/** The world, whole, on nothing: the Bourse's, lit from off the page. */
export async function drawTitleWorld(width: number, height: number, density: number): Promise<HTMLCanvasElement> {
  const { system } = home();
  const port = system.ports.find((candidate) => candidate.id === BERTH);
  if (!port) throw new Error(`no berth "${BERTH}" in "${SYSTEM}" to draw the title's world from`);

  const renderer = await offscreenRenderer();
  const look = worldLook(`${system.id}:${port.id}`, port.world, port.surfaceColour, port.accentColour);
  const side = WORLD_RADIUS * height * look.extent * 2;
  const world = createWorldMesh(
    look,
    { angle: STAR_ANGLE, lift: STAR_LIFT, colour: sceneLightOf(system).sun },
    side,
    side,
  );
  world.position.set(width * WORLD_X, height * WORLD_Y);
  const stage = new Container();
  stage.addChild(world);
  const canvas = renderer.extract.canvas({
    target: stage,
    frame: new Rectangle(0, 0, width, height),
    resolution: resolutionFor(width, density),
    clearColor: [0, 0, 0, 0],
  }) as HTMLCanvasElement;
  stage.removeChild(world);
  destroyWorldMesh(world);
  stage.destroy();
  return canvas;
}

/**
 * The convoy, on nothing.
 *
 * Resolves with no canvas if the bakery has not produced a single hull in
 * time: the title is a door, and it does not stay shut for a picture.
 */
export async function drawTitleConvoy(
  width: number,
  height: number,
  density: number,
  cancelled: () => boolean,
): Promise<HTMLCanvasElement | undefined> {
  const { system } = home();
  const { blueprints, modules } = content();
  const bakery = hullBakery(modules);
  const wanted = CONVOY.flatMap((berth) => {
    const blueprint = blueprints.get(berth.draught);
    return blueprint ? [{ berth, blueprint }] : [];
  });

  // Ask for all of them at once, then wait for the oven.
  const deadline = performance.now() + BAKE_WAIT_MS;
  for (;;) {
    const waiting = wanted.filter(
      ({ blueprint }) => !bakery.get(blueprint) && bakery.failure(blueprint) === undefined,
    );
    if (waiting.length === 0 || performance.now() > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, BAKE_POLL_MS));
    if (cancelled()) return undefined;
  }

  const renderer = await offscreenRenderer();
  if (cancelled()) return undefined;

  const p = palette();
  const atlas = fxAtlas();
  const light = sceneLightOf(system);
  const zoom = (height * CELL) / (6 * PX_PER_UNIT);
  const stage = new Container();
  const made: { destroy(): void }[] = [];

  for (const { berth, blueprint } of wanted) {
    const bake = bakery.get(blueprint);
    if (!bake) continue;
    const art = hullArtOf(bake, blueprint, modules);
    const hull = createLitHull(art.material, art.anchor, light);
    hull.light(STAR_ANGLE, HEADING);
    hull.look(lookOf(berth.dress(blueprint)));
    hull.mesh.scale.set(PX_PER_UNIT / art.texturePxPerUnit);

    const root = new Container();
    // The flight view's own plume, held at one moment of a steady burn.
    const length = (18 + 46 * BURN) * (PX_PER_UNIT / 2);
    for (const nozzle of art.nozzles) {
      const mouth = nozzle.halfWidth * PX_PER_UNIT;
      const flame = (tint: number, long: number, wide: number, alpha: number): Sprite => {
        const sprite = new Sprite(atlas.flame);
        sprite.blendMode = 'add';
        sprite.tint = tint;
        sprite.anchor.set(0, 0.5);
        sprite.rotation = Math.PI;
        sprite.position.set(nozzle.x * PX_PER_UNIT, nozzle.y * PX_PER_UNIT);
        sprite.scale.set(long / atlas.flame.width, wide / atlas.flame.height);
        sprite.alpha = alpha;
        return sprite;
      };
      const glow = new Sprite(atlas.glow);
      glow.blendMode = 'add';
      glow.tint = p.amberBright;
      glow.anchor.set(0.5);
      glow.position.set(nozzle.x * PX_PER_UNIT, nozzle.y * PX_PER_UNIT);
      glow.scale.set((mouth * (2.4 + 2.2 * BURN)) / atlas.glow.width);
      glow.alpha = 0.3 + 0.5 * BURN;
      root.addChild(
        flame(p.amber, length, mouth * 2.9, 0.3 + 0.45 * BURN),
        flame(mix(p.amberBright, 0xffffff, 0.45), length * 0.62, mouth * 1.5, 0.55 + 0.4 * BURN),
        glow,
      );
    }
    root.addChild(hull.mesh);
    root.rotation = HEADING;
    root.scale.set(zoom);
    root.position.set(width * berth.x, height * berth.y);
    stage.addChild(root);
    made.push(hull, art.material);
  }

  if (stage.children.length === 0) {
    stage.destroy();
    return undefined;
  }

  const canvas = renderer.extract.canvas({
    target: stage,
    frame: new Rectangle(0, 0, width, height),
    resolution: resolutionFor(width, density),
    clearColor: [0, 0, 0, 0],
  }) as HTMLCanvasElement;
  for (const thing of made) thing.destroy();
  stage.destroy({ children: true });
  return canvas;
}
