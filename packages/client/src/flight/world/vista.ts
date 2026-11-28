/**
 * A berth's vista: its own world from close above, under its own sky.
 *
 * The flight view shows a berth's world whole. Alongside, the captain is in
 * orbit over it, so the vista is a stretch of the same world's limb — the
 * same shader looking through a narrower window — with the terminator
 * running across it, the lit side toward the star and the towns showing on
 * the dark one. Behind it is the region's sky as the flight view draws it.
 *
 * Made once per visit on the page's offscreen renderer and handed back as a
 * canvas.
 */

import { Container, Rectangle } from 'pixi.js';
import { content } from '@marque/shared';

import { createBackdrop } from '../backdrop.ts';
import { sceneLightOf } from '../hull/hullArt.ts';
import { offscreenRenderer } from '../offscreen.ts';
import { palette } from '../palette.ts';
import { createWorldMesh, destroyWorldMesh, worldLook } from './world.ts';

/** How much of the body the vista spans across, in body radii either side of centre. */
const HALF_SPAN = 0.46;
/** Where the limb's highest point sits, as a fraction of the vista's height. */
const HORIZON = 0.6;
/** The star: low and to the right, so day and night share the frame. */
const STAR_ANGLE = (-15 * Math.PI) / 180;
const STAR_LIFT = 0.25;
/** The widest the vista is drawn, in pixels; it is soft, and scales. */
const MAX_WIDTH_PX = 1600;

/**
 * Draw the vista for a berth at a size in CSS pixels. Throws if the berth is
 * not in this build's content: a vista of some other world would be worse
 * than none.
 */
export async function drawVista(
  systemId: string,
  portId: string,
  width: number,
  height: number,
  density: number,
): Promise<HTMLCanvasElement> {
  const system = content().systems.get(systemId);
  const port = system?.ports.find((candidate) => candidate.id === portId);
  if (!system || !port) throw new Error(`no berth "${portId}" in "${systemId}" to draw a vista of`);

  const renderer = await offscreenRenderer();
  const resolution = Math.min(density, MAX_WIDTH_PX / width);

  const stage = new Container();
  const backdrop = createBackdrop(renderer, system.region, `${system.id}:${port.id}:vista`, true);
  backdrop.update(0, 0, 1, width, height);
  stage.addChild(backdrop.view);

  const halfHeight = (HALF_SPAN * height) / width;
  const look = worldLook(`${system.id}:${port.id}`, port.world, port.surfaceColour, port.accentColour);
  const world = createWorldMesh(
    look,
    { angle: STAR_ANGLE, lift: STAR_LIFT, colour: sceneLightOf(system).sun },
    width,
    height,
    { cx: 0, cy: -1 + halfHeight * (1 - 2 * HORIZON), halfWidth: HALF_SPAN, halfHeight },
  );
  world.position.set(width / 2, height / 2);
  stage.addChild(world);

  const canvas = renderer.extract.canvas({
    target: stage,
    frame: new Rectangle(0, 0, width, height),
    resolution,
    clearColor: palette().void,
  }) as HTMLCanvasElement;

  stage.removeChild(world);
  destroyWorldMesh(world);
  backdrop.destroy();
  stage.destroy();
  return canvas;
}
