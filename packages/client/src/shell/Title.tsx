/**
 * The title.
 *
 * The first thing anybody sees, so it says what this is and gets out of the
 * way: the name, the premise in one line, and the three doors — in, settings,
 * credits. A captain who has been here before is let straight through; this
 * is for the first time and for whenever they come back to change something.
 *
 * Behind the plate is a sky from the game itself (`titleScene.ts`), in three
 * layers that drift at different rates. The doors do not wait for it: the
 * plate is up at once and the picture comes up behind it as each layer is
 * drawn.
 */

import { useEffect, useRef, useState } from 'react';

import type { SoloStatus } from '../solo.ts';

import { drawTitleConvoy, drawTitleSky, drawTitleWorld } from './titleScene.ts';
import './shell.css';

/** How long the page has to hold a size before the picture is drawn for it. */
const SETTLE_MS = 160;

type Layer = 'sky' | 'world' | 'convoy';

/**
 * What the single-player build says about itself under the version.
 *
 * In plain terms and not the game's own, because it is about the build and
 * not about the world: where the world is, and whether it has come up.
 */
function soloLine(solo: SoloStatus): string {
  switch (solo.kind) {
    case 'starting':
      return 'Single-player build. Opening the world kept in this browser.';
    case 'up':
      if (solo.keeping === 'throwaway') {
        return 'Single-player build. A throwaway world, as asked: it runs in this browser and lasts until this page is closed.';
      }
      if (solo.keeping === 'nowhere') {
        return 'Single-player build. This browser gives it nowhere to keep the world, so it lasts until this page is closed.';
      }
      return solo.restored
        ? 'Single-player build. The world runs in this browser and is kept here.'
        : 'Single-player build. A new world has been made. It runs in this browser and is kept here.';
    case 'failed':
      if (solo.reason === 'open-elsewhere') {
        return 'Single-player build. Its world is open in another tab, so it has not been opened here.';
      }
      if (solo.reason === 'unsupported') {
        return 'Single-player build. This browser will not run its world.';
      }
      return 'Single-player build. The world kept in this browser would not open.';
  }
}

export function Title({
  version,
  returning,
  solo,
  onEnter,
  onSettings,
  onCredits,
}: {
  readonly version: string;
  /** True when this device already has a captain on the Register. */
  readonly returning: boolean;
  /** How the single-player world's start is going. Undefined against a server. */
  readonly solo?: SoloStatus | undefined;
  onEnter: () => void;
  onSettings: () => void;
  onCredits: () => void;
}): React.JSX.Element {
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const skyRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const convoyRef = useRef<HTMLDivElement | null>(null);
  const [shown, setShown] = useState<ReadonlySet<Layer>>(new Set());
  /** `drawn` when every layer that is going to arrive has; `failed` with why. */
  const [scene, setScene] = useState<'drawing' | 'drawn' | 'failed'>('drawing');

  useEffect(() => {
    const host = sceneRef.current;
    if (!host) return;

    let cancelled = false;
    let run = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let drawnFor = '';

    const draw = async (): Promise<void> => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (width === 0 || height === 0) return;
      const density = window.devicePixelRatio || 1;
      const key = `${width}x${height}@${density}`;
      if (key === drawnFor) return;
      drawnFor = key;
      const mine = ++run;
      const stale = (): boolean => cancelled || mine !== run;

      const place = (layer: Layer, holder: HTMLDivElement | null, canvas: HTMLCanvasElement): void => {
        if (!holder) return;
        holder.replaceChildren(canvas);
        setShown((before) => new Set(before).add(layer));
      };

      try {
        const sky = await drawTitleSky(width, height, density);
        if (stale()) return;
        place('sky', skyRef.current, sky);

        const world = await drawTitleWorld(width, height, density);
        if (stale()) return;
        place('world', worldRef.current, world);

        const convoy = await drawTitleConvoy(width, height, density, stale);
        if (stale()) return;
        if (convoy) place('convoy', convoyRef.current, convoy);
        setScene('drawn');
      } catch (error) {
        // The doors still work without the picture; say why there is none.
        console.error(`title scene: ${error instanceof Error ? error.message : String(error)}`);
        if (!stale()) setScene('failed');
      }
    };

    void draw();
    const observer = new ResizeObserver(() => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => void draw(), SETTLE_MS);
    });
    observer.observe(host);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  const layer = (name: Layer): string =>
    `title__layer title__layer--${name}${shown.has(name) ? ' title__layer--shown' : ''}`;

  return (
    <main className="title" aria-label="Marque" data-scene={scene}>
      <div ref={sceneRef} className="title__scene" aria-hidden="true">
        <div ref={skyRef} className={layer('sky')} />
        <div ref={worldRef} className={layer('world')} />
        <div ref={convoyRef} className={layer('convoy')} />
      </div>

      <div className="title__plate panel">
        <h1 className="title__name">Marque</h1>
        <p className="title__line">
          Nobody governs settled space. Three chartered companies do, and everything
          else runs on paper.
        </p>

        <div className="title__doors">
          <button type="button" className="button button--primary" onClick={onEnter} autoFocus>
            {returning ? 'Back to the Reach' : 'Enter the Register'}
          </button>
          <button type="button" className="button" onClick={onSettings}>
            Settings
          </button>
          <button type="button" className="button" onClick={onCredits}>
            Credits
          </button>
        </div>

        <p className="title__version micro">{version}</p>
        {solo !== undefined && (
          <p className="title__solo micro" data-world={solo.kind}>
            {soloLine(solo)}
          </p>
        )}
      </div>
    </main>
  );
}
