/**
 * One renderer for everything drawn off the flight view.
 *
 * A hull's preview in the Yard, a berth's vista, the title's sky: each is a
 * still picture made with the flight view's own shaders and then handed to
 * the page as a canvas. They share one WebGL context, because a browser
 * allows only a handful and a context per picture would spend them.
 */

import { autoDetectRenderer, type Renderer } from 'pixi.js';

let rendering: Promise<Renderer> | undefined;

export function offscreenRenderer(): Promise<Renderer> {
  rendering ??= autoDetectRenderer({
    preference: 'webgl',
    antialias: false,
    backgroundAlpha: 0,
    width: 16,
    height: 16,
  });
  return rendering;
}
