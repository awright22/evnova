/**
 * Bearings: which way the things worth flying to lie, when they are off the glass.
 *
 * A system is tens of thousands of units across and the glass shows a few
 * hundred of them, so nearly everything a captain might steer for is out of
 * sight nearly all the time. The scope says which way a contact lies, at the
 * size of a postage stamp in the corner. This says it where the captain is
 * looking: a small chevron on a ring round the hull, pointing at each berth,
 * at the marked hull and at anybody sailing in convoy, with its name and how
 * far off it is. A thing that is on the glass has no chevron, because it is
 * its own.
 *
 * Positioned by the flight loop through transforms on a handful of elements:
 * no React, no layout, nothing redrawn but text that has changed.
 */

export interface Bearing {
  /** Stable for the life of the thing, so its element is kept. */
  readonly id: string;
  readonly name: string;
  /** Where it is, in world units. */
  readonly x: number;
  readonly y: number;
  /** How far off the hull, in world units. */
  readonly distance: number;
  /** How large it is, in world units from its middle, when it is a world. */
  readonly radius?: number;
  readonly tone: 'berth' | 'nearest' | 'mark' | 'hostile' | 'convoy';
}

export interface BearingView {
  /** The world point at the middle of the glass, and pixels to a world unit there. */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

/** The ring, as fractions of the glass: wide and low, clear of every corner panel. */
const RING_X = 0.33;
const RING_Y = 0.26;
/** A thing this far inside the edge of the glass is in sight and needs no chevron. */
const IN_SIGHT_MARGIN = 24;
/** How much of a world's radius may be off the glass before it counts as out of sight. */
const WORLD_IN_SIGHT = 0.55;

interface Shown {
  readonly root: HTMLDivElement;
  readonly chevron: HTMLSpanElement;
  readonly name: HTMLSpanElement;
  readonly range: HTMLSpanElement;
  lastName: string;
  lastRange: string;
  lastTone: string;
}

/** 640, 2.4k, 18k: two figures is all a bearing is good for. */
export function formatRange(units: number): string {
  if (units < 1000) return String(Math.round(units / 10) * 10);
  if (units < 10_000) return `${(units / 1000).toFixed(1)}k`;
  return `${Math.round(units / 1000)}k`;
}

/**
 * Where on the ring a bearing sits, or nothing when its subject is in sight.
 * Pure, so it can be tested without a page.
 */
export function placeBearing(
  bearing: Pick<Bearing, 'x' | 'y' | 'radius'>,
  view: BearingView,
): { x: number; y: number; angle: number } | undefined {
  const sx = view.width / 2 + (bearing.x - view.x) * view.scale;
  const sy = view.height / 2 + (bearing.y - view.y) * view.scale;
  // A world is in sight when a fair piece of its disc is, not only its middle.
  const margin = IN_SIGHT_MARGIN - (bearing.radius ?? 0) * view.scale * WORLD_IN_SIGHT;
  const inSight =
    sx >= margin
    && sx <= view.width - margin
    && sy >= margin
    && sy <= view.height - margin;
  if (inSight) return undefined;

  // Where the line from the hull to the thing crosses the ring, so the
  // chevron lies on the bearing it points along.
  const angle = Math.atan2(sy - view.height / 2, sx - view.width / 2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rx = view.width * RING_X;
  const ry = view.height * RING_Y;
  const reach = 1 / Math.hypot(cos / rx, sin / ry);
  return {
    x: view.width / 2 + cos * reach,
    y: view.height / 2 + sin * reach,
    angle,
  };
}

export class BearingRing {
  private readonly shown = new Map<string, Shown>();

  constructor(private readonly host: HTMLElement) {}

  update(bearings: readonly Bearing[], view: BearingView): void {
    const live = new Set<string>();

    for (const bearing of bearings) {
      const at = placeBearing(bearing, view);
      if (!at) continue;
      live.add(bearing.id);

      let item = this.shown.get(bearing.id);
      if (!item) {
        item = this.make();
        this.shown.set(bearing.id, item);
      }

      // The label hangs on the outer side of its chevron, so it reads away
      // from the hull and never across it.
      const west = Math.cos(at.angle) < 0;
      item.root.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(${west ? '-100%' : '0'}, -50%)`;
      item.root.classList.toggle('bearing--west', west);
      item.chevron.style.transform = `rotate(${at.angle.toFixed(3)}rad)`;

      const range = formatRange(bearing.distance);
      if (item.lastName !== bearing.name) {
        item.name.textContent = bearing.name;
        item.lastName = bearing.name;
      }
      if (item.lastRange !== range) {
        item.range.textContent = range;
        item.lastRange = range;
      }
      if (item.lastTone !== bearing.tone) {
        item.root.dataset.tone = bearing.tone;
        item.lastTone = bearing.tone;
      }
    }

    for (const [id, item] of this.shown) {
      if (live.has(id)) continue;
      item.root.remove();
      this.shown.delete(id);
    }
  }

  private make(): Shown {
    const root = document.createElement('div');
    root.className = 'bearing';
    const chevron = document.createElement('span');
    chevron.className = 'bearing__chevron';
    const label = document.createElement('span');
    label.className = 'bearing__label';
    const name = document.createElement('span');
    name.className = 'bearing__name';
    const range = document.createElement('span');
    range.className = 'bearing__range data';
    label.append(name, range);
    root.append(chevron, label);
    this.host.append(root);
    return { root, chevron, name, range, lastName: '', lastRange: '', lastTone: '' };
  }

  destroy(): void {
    for (const item of this.shown.values()) item.root.remove();
    this.shown.clear();
  }
}
