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
  /** The ring to hang them on, where it is not the usual one. */
  readonly ring?: BearingRingShape | undefined;
}

/** A ring's two half-widths, as fractions of the glass. */
export interface BearingRingShape {
  readonly x: number;
  readonly y: number;
}

/** The ring, as fractions of the glass: wide and low, clear of every corner panel. */
const RING: BearingRingShape = { x: 0.33, y: 0.26 };

/**
 * The ring on a small glass.
 *
 * The instruments along the top and the helm along the bottom leave a band
 * about a third of the glass high, so the ring is drawn in to lie inside it:
 * low enough that a chevron and its label clear the plates above and the
 * travel line below, and narrow enough that a label hung outward from its
 * east end stops short of the edge of the glass.
 */
export const SMALL_GLASS_RING: BearingRingShape = { x: 0.24, y: 0.14 };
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

/** How tall a label stands on the glass, in pixels, and so how far two must be apart. */
const ROW = 18;
/** Two labels on the same side whose chevrons are nearer than this share ground. */
const LABEL_REACH = 210;

/**
 * Step bearings that would sit on one another apart, a row at a time.
 *
 * Two berths in a line from the hull are on one bearing, so their chevrons
 * came out at one point of the ring and their names were printed over each
 * other: "Underwriters' Hall 28k" through "the Bourse 25k", legible as
 * neither. Given nearest first. The nearest keeps its place, which is the
 * one a captain is likeliest to be steering by, and each one after it that
 * would land on a label already down is moved a row below, then a row above,
 * then two. The chevron goes with its label and still points the true way: a
 * row is a few degrees round the ring, and a bearing is not a compass.
 *
 * Returns how far down each is moved, in pixels. Pure, so it can be tested
 * without a page.
 */
export function separate(
  placed: readonly { readonly x: number; readonly y: number; readonly west: boolean }[],
): number[] {
  const down: { x: number; y: number; west: boolean }[] = [];
  const moved: number[] = [];

  for (const item of placed) {
    let dy = 0;
    for (let step = 0; step < 9; step += 1) {
      // 0, one below, one above, two below, two above…
      dy = step === 0 ? 0 : (step % 2 === 1 ? (step + 1) / 2 : -step / 2) * ROW;
      const y = item.y + dy;
      const taken = down.some(
        (other) =>
          other.west === item.west
          && Math.abs(other.x - item.x) < LABEL_REACH
          && Math.abs(other.y - y) < ROW,
      );
      if (!taken) break;
    }
    moved.push(dy);
    down.push({ x: item.x, y: item.y + dy, west: item.west });
  }

  return moved;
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
  const ring = view.ring ?? RING;
  const rx = view.width * ring.x;
  const ry = view.height * ring.y;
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

    // Everything that needs a chevron, nearest first, so that when two of
    // them want the same ground it is the nearer that keeps it.
    const placed: { bearing: Bearing; at: { x: number; y: number; angle: number }; west: boolean }[] = [];
    for (const bearing of bearings) {
      const at = placeBearing(bearing, view);
      // The label hangs on the outer side of its chevron, so it reads away
      // from the hull and never across it.
      if (at) placed.push({ bearing, at, west: Math.cos(at.angle) < 0 });
    }
    placed.sort((a, b) => a.bearing.distance - b.bearing.distance);
    const moved = separate(placed.map(({ at, west }) => ({ x: at.x, y: at.y, west })));

    for (const [index, { bearing, at, west }] of placed.entries()) {
      live.add(bearing.id);

      let item = this.shown.get(bearing.id);
      if (!item) {
        item = this.make();
        this.shown.set(bearing.id, item);
      }

      const y = at.y + (moved[index] ?? 0);
      item.root.style.transform = `translate(${at.x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${west ? '-100%' : '0'}, -50%)`;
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
