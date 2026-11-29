/**
 * What machine a browser page is running on.
 *
 * A rate, a frame time or a round trip that a tool measures in a browser is a
 * reading of the machine as much as of the game. One CI job read the
 * single-player server at 25.2 steps a second on one run and 30.0 on another,
 * and the docs explained the first with a processor count nobody had read off
 * the runner. A tool prints this beside such a figure, so what the machine was
 * is in the same line as what was measured on it.
 */

/** Just enough of a Playwright page to ask it a question. */
interface Asked {
  evaluate(source: string): Promise<unknown>;
}

export interface MachineSeen {
  /** Logical processors, as the browser reports them to a page. */
  readonly processors: number;
  /** The graphics driver's own name for what draws WebGL; `none` if the page can have no WebGL. */
  readonly renderer: string;
  /** Whether that name is a rasteriser that runs on the processors, so no graphics card is drawing. */
  readonly software: boolean;
}

/** Names the rasterisers that draw on the processors give themselves. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|software/i;

/**
 * Ask a page what it is running on.
 *
 * The question is passed as source text and not as a function: the tools run
 * through esbuild, which rewrites a function to call a `__name` helper that
 * does not exist inside the page.
 *
 * The page makes a WebGL context to read the driver's name from and gives it
 * straight back, so a page that is drawing a sky keeps the one it has.
 */
export async function machineSeen(page: Asked): Promise<MachineSeen> {
  const answer = await page.evaluate(`(function () {
    var canvas = document.createElement('canvas');
    var gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    var renderer = 'none';
    if (gl) {
      var named = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String(named ? gl.getParameter(named.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      var given = gl.getExtension('WEBGL_lose_context');
      if (given) given.loseContext();
    }
    return { processors: navigator.hardwareConcurrency, renderer: renderer };
  })()`);

  const seen = answer as { processors?: unknown; renderer?: unknown } | null;
  if (
    seen === null ||
    typeof seen !== 'object' ||
    typeof seen.processors !== 'number' ||
    !(seen.processors >= 1) ||
    typeof seen.renderer !== 'string'
  ) {
    throw new Error(`the page did not say what machine it is on. It answered: ${JSON.stringify(answer)}`);
  }
  return {
    processors: seen.processors,
    renderer: seen.renderer,
    software: SOFTWARE_RENDERER.test(seen.renderer),
  };
}

/** The same, as a phrase to end a measurement's line with. */
export function describeMachine(seen: MachineSeen): string {
  const processors = `${seen.processors} processor${seen.processors === 1 ? '' : 's'}`;
  if (seen.renderer === 'none') return `${processors} and no WebGL`;
  return `${processors}, drawing ${seen.software ? 'in software' : 'on a graphics card'} (${seen.renderer})`;
}
