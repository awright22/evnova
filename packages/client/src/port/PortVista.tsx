/**
 * The vista.
 *
 * A port seen from the berth: the world below, its star, and the structure
 * you are tied to. The world is the berth's own — the one the flight view
 * showed on the way in, from closer and by the same shader — under its
 * region's sky; the gantry and the star's glare are drawn over it here. None
 * of it is a photograph.
 *
 * The world is drawn off the page and arrives a moment after the screen
 * does, so the canvas opens on the void and the picture fades up into it.
 */

import { useEffect, useRef, useState } from 'react';
import { Rng } from '@marque/shared';

import type { ChartPort, ChartSystem } from '../map/galaxy.ts';
import { darken, lighten, palette, rgb } from '../flight/palette.ts';
import { drawVista } from '../flight/world/vista.ts';

/** How long the canvas has to hold a size before the world is drawn for it. */
const SETTLE_MS = 120;

export function PortVista({
  port,
  system,
}: {
  port: ChartPort;
  system: ChartSystem;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let drawnFor = '';

    const draw = async (): Promise<void> => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;
      const key = `${width}x${height}@${dpr}`;
      if (key === drawnFor) return;

      let world: HTMLCanvasElement;
      try {
        world = await drawVista(system.id, port.id, width, height, dpr);
      } catch (error) {
        // The berth still works without its picture; say why there is none.
        console.error(`port vista: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      if (cancelled) return;
      drawnFor = key;

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(world, 0, 0, width, height);

      const p = palette();
      const rng = new Rng(`vista:${system.id}:${port.id}`);

      // The system's star, low and hard, on the side the world is lit from.
      const starX = width * 0.8;
      const starY = height * 0.2;
      const glow = ctx.createRadialGradient(starX, starY, 0, starX, starY, 150);
      glow.addColorStop(0, 'rgba(255,255,255,0.9)');
      glow.addColorStop(0.06, 'rgba(255,250,240,0.75)');
      glow.addColorStop(0.2, 'rgba(240,210,160,0.28)');
      glow.addColorStop(1, 'rgba(240,210,160,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = glow;
      ctx.fillRect(starX - 160, starY - 160, 320, 320);
      ctx.globalCompositeOperation = 'source-over';

      // The berth itself: a gantry across the foreground, lit from the star.
      const structure = darken(p.rule, 0.25);
      ctx.fillStyle = css(structure);
      ctx.fillRect(0, height - 54, width, 10);
      ctx.fillStyle = css(lighten(structure, 0.22));
      ctx.fillRect(0, height - 54, width, 1);
      ctx.fillStyle = css(darken(structure, 0.4));
      ctx.fillRect(0, height - 44, width, 4);

      for (let x = 18; x < width; x += 96) {
        ctx.fillStyle = css(structure);
        ctx.fillRect(x, height - 54, 12, 54);
        // The star is to the right: that edge of each mast catches it.
        ctx.fillStyle = css(lighten(structure, 0.22));
        ctx.fillRect(x + 10, height - 54, 2, 54);
        ctx.fillStyle = css(darken(structure, 0.35));
        ctx.fillRect(x, height - 54, 2, 54);
        // A lit window or two per mast.
        ctx.fillStyle = css(p.amber);
        ctx.globalAlpha = 0.75;
        ctx.fillRect(x + 4, height - 44 + rng.range(4, 30), 4, 3);
        ctx.globalAlpha = 1;
      }

      setShown(true);
    };

    const schedule = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => void draw(), SETTLE_MS);
    };

    void draw();
    const observer = new ResizeObserver(schedule);
    observer.observe(canvas);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      observer.disconnect();
    };
  }, [port, system]);

  return (
    <canvas
      ref={canvasRef}
      className={`port__vista${shown ? ' port__vista--shown' : ''}`}
      aria-hidden="true"
    />
  );
}

function css(colour: number): string {
  const [r, g, b] = rgb(colour);
  return `rgb(${r},${g},${b})`;
}
