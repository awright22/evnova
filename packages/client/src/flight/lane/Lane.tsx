/**
 * In the lane.
 *
 * A jump takes the hull out of one system's room and into another's, and for
 * the length of that the captain is nowhere. This is what nowhere looks like:
 * the hull steady in the middle of the glass and the sky drawn out into lines
 * along the heading it jumped on, in the colour of the region it is bound
 * for. It opens out of the flight view's whiteout and ends when the far room
 * has the hull, which is when the flight view comes back up from white.
 *
 * Drawn on a 2D canvas: a few hundred lines, with nothing else on the page
 * competing for the frame. Under reduced motion it is one still frame.
 */

import { useEffect, useMemo, useRef } from 'react';
import { content, boundsOf, placeAll, Rng } from '@marque/shared';

import { HullPreview } from '../hull/HullPreview.tsx';
import { nebulaFor, rgb } from '../palette.ts';
import { motionIsReduced } from '../../shell/settings.ts';
import { glassFit } from '../camera.ts';
import type { TakenHull } from './taken.ts';
import './lane.css';

/**
 * Screen pixels to a hull cell: the flight view's own scale, so the hull does
 * not jump. On a small glass the flight view draws the world smaller, and
 * the hull here is brought down by the same share (`glassFit`).
 */
const CELL_PX = 18;
/** The margin the hull's picture carries round the grid, in cells. */
const PICTURE_MARGIN = 1.1;
/** Seconds for the lines to reach their full length and speed. */
const RUN_UP = 0.55;
/** The moment a still frame shows, in seconds: the lane at full run. */
const STILL_AT = 1.2;

interface Line {
  /** Where across the heading it runs, as a fraction of the field, −0.5..0.5. */
  readonly across: number;
  /** Where along it starts, the same. */
  readonly along: number;
  /** Length at full run, as a fraction of the field. */
  readonly length: number;
  /** Field lengths a second. */
  readonly speed: number;
  readonly width: number;
  readonly alpha: number;
  /** 0 the sky's own white, 1 the region's colour. */
  readonly tint: number;
}

function linesFor(seed: string): Line[] {
  const rng = new Rng(`lane:${seed}`);
  const lines: Line[] = [];
  // Far, fine and many; near, long and few. Three depths of the same sky.
  const depths = [
    { count: 170, length: [0.05, 0.16], speed: [0.5, 0.9], width: [0.6, 1], alpha: [0.14, 0.42] },
    { count: 80, length: [0.14, 0.34], speed: [1.0, 1.7], width: [0.9, 1.6], alpha: [0.22, 0.62] },
    { count: 26, length: [0.3, 0.6], speed: [2.0, 3.0], width: [1.5, 2.6], alpha: [0.3, 0.8] },
  ] as const;
  for (const depth of depths) {
    for (let i = 0; i < depth.count; i++) {
      lines.push({
        across: rng.range(-0.5, 0.5),
        along: rng.range(-0.5, 0.5),
        length: rng.range(depth.length[0], depth.length[1]),
        speed: rng.range(depth.speed[0], depth.speed[1]),
        width: rng.range(depth.width[0], depth.width[1]),
        alpha: rng.range(depth.alpha[0], depth.alpha[1]),
        tint: rng.next() < 0.45 ? rng.range(0.5, 1) : rng.range(0, 0.25),
      });
    }
  }
  return lines;
}

/** Broad, faint ribbons of the region's colour: the lane's own body. */
function ribbonsFor(seed: string): Line[] {
  const rng = new Rng(`lane-ribbons:${seed}`);
  return Array.from({ length: 9 }, () => ({
    across: rng.range(-0.5, 0.5),
    along: rng.range(-0.5, 0.5),
    length: rng.range(0.7, 1.3),
    speed: rng.range(0.25, 0.6),
    width: rng.range(18, 60),
    alpha: rng.range(0.05, 0.11),
    tint: 1,
  }));
}

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

function drawLane(
  canvas: HTMLCanvasElement,
  lines: readonly Line[],
  ribbons: readonly Line[],
  heading: number,
  hue: number,
  seconds: number,
): void {
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);

  const [hr, hg, hb] = rgb(hue);
  const run = smooth(seconds / RUN_UP);

  // The region ahead, as a glow the hull sits against.
  const reach = Math.hypot(width, height) / 2;
  const glow = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, reach);
  glow.addColorStop(0, `rgba(${hr},${hg},${hb},${0.2 * run})`);
  glow.addColorStop(0.45, `rgba(${hr},${hg},${hb},${0.07 * run})`);
  glow.addColorStop(1, `rgba(${hr},${hg},${hb},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Everything else is drawn in the heading's own frame: x runs forward.
  const field = reach * 2;
  ctx.translate(width / 2, height / 2);
  ctx.rotate(heading);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  const pass = (set: readonly Line[], soft: boolean): void => {
    for (const line of set) {
      const length = line.length * field * (0.12 + 0.88 * run);
      // The sky goes aft: lines travel toward −x and come round again.
      const span = field + length;
      const travelled = line.speed * field * (seconds * (0.35 + 0.65 * run));
      const offset = (((line.along + 0.5) * span - travelled) % span + span) % span;
      const head = offset - span / 2;
      const y = line.across * field;
      const r = Math.round(221 + (hr - 221) * line.tint);
      const g = Math.round(227 + (hg - 227) * line.tint);
      const b = Math.round(236 + (hb - 236) * line.tint);
      // A line is brightest where it leads and thins out behind; a ribbon
      // has no leading edge at all, or its square end would show.
      const fade = ctx.createLinearGradient(head, y, head + length, y);
      fade.addColorStop(0, `rgba(${r},${g},${b},${soft ? 0 : line.alpha * run})`);
      if (soft) fade.addColorStop(0.3, `rgba(${r},${g},${b},${line.alpha * run})`);
      fade.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.strokeStyle = fade;
      ctx.lineWidth = line.width;
      ctx.beginPath();
      ctx.moveTo(head, y);
      ctx.lineTo(head + length, y);
      ctx.stroke();
    }
  };
  ctx.lineCap = 'butt';
  pass(ribbons, true);
  ctx.lineCap = 'round';
  pass(lines, false);
}

export function Lane({
  to,
  name,
  hue,
  hull,
  still,
}: {
  /** The system the lane leads to: seeds the sky, so each lane is its own. */
  readonly to: string;
  /** Its in-world name. */
  readonly name: string;
  /** The colour of the region it is in. */
  readonly hue: number;
  /** The hull the lane took, when the flight view left word of one. */
  readonly hull: TakenHull | undefined;
  /** Hold one frame rather than run: captures, and reduced motion. */
  readonly still?: boolean;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lines = useMemo(() => linesFor(to), [to]);
  const ribbons = useMemo(() => ribbonsFor(to), [to]);
  const held = useMemo(() => still === true || motionIsReduced(), [still]);
  // East when nobody left word: a lane has to run some way.
  const heading = hull?.heading ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (held) {
      const once = (): void => drawLane(canvas, lines, ribbons, heading, hue, STILL_AT);
      once();
      const observer = new ResizeObserver(once);
      observer.observe(canvas);
      return () => observer.disconnect();
    }

    let frame = 0;
    const began = performance.now();
    const tick = (now: number): void => {
      drawLane(canvas, lines, ribbons, heading, hue, (now - began) / 1000);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [held, lines, ribbons, heading, hue]);

  const picture = useMemo(() => {
    if (!hull) return undefined;
    const bounds = boundsOf(placeAll(hull.blueprint.placements, content().modules));
    return Math.ceil((Math.max(bounds.width, bounds.height) + PICTURE_MARGIN * 2) * CELL_PX);
  }, [hull]);

  return (
    <main className={`lane${held ? ' lane--still' : ''}`} data-lane={to}>
      <canvas ref={canvasRef} className="lane__sky" aria-hidden="true" />
      {hull && picture !== undefined && (
        <div
          className="lane__hull"
          // The hull's picture has its bow to the east, which is a heading of zero.
          style={{
            transform: `translate(-50%, -50%) rotate(${heading}rad) scale(${glassFit(window.innerWidth, window.innerHeight)})`,
          }}
        >
          <HullPreview
            blueprint={hull.blueprint}
            dress={hull.dress}
            width={picture}
            height={picture}
            label="Your hull, in the lane"
          />
        </div>
      )}
      <div className="lane__caption panel" role="status">
        <span className="label">In the lane</span>
        <span className="lane__name">{name}</span>
      </div>
      <div className="lane__release" aria-hidden="true" />
    </main>
  );
}

/**
 * The lane on its own, for looking at.
 *
 * `/?lane=<system>` with `&heading=<degrees>`, `&draught=<blueprint id>` and
 * `&still=1`. Reads the bundled content and never touches the server.
 */
export function LanePage({ to }: { readonly to: string }): React.JSX.Element {
  const params = new URLSearchParams(window.location.search);
  const { systems, blueprints } = content();
  const system = systems.get(to);
  const blueprint = blueprints.get(params.get('draught') ?? '') ?? [...blueprints.values()][0];
  const degrees = Number(params.get('heading') ?? '-30');
  if (!system || !blueprint) {
    // A working page that cannot find what it was asked for says so.
    return (
      <main className="lane" data-lane-missing={to}>
        <div className="lane__caption panel" role="alert">
          <span className="label">No such lane</span>
          <span className="lane__name">{to}</span>
        </div>
      </main>
    );
  }
  return (
    <Lane
      to={system.id}
      name={system.name}
      hue={nebulaFor(system.region)}
      hull={{
        blueprint,
        dress: { kind: 'captain', paint: blueprint.paint },
        heading: ((Number.isFinite(degrees) ? degrees : -30) * Math.PI) / 180,
      }}
      still={params.get('still') !== null}
    />
  );
}
