import { describe, expect, it } from 'vitest';

import {
  SMALL_GLASS_RING,
  formatRange,
  placeBearing,
  separate,
  type BearingView,
} from './bearings.ts';

const view: BearingView = { x: 1000, y: -500, scale: 3, width: 1200, height: 800 };

describe('placeBearing', () => {
  it('gives nothing for a thing that is on the glass', () => {
    expect(placeBearing({ x: 1000, y: -500 }, view)).toBeUndefined();
    expect(placeBearing({ x: 1150, y: -400 }, view)).toBeUndefined();
  });

  it('gives a chevron for a thing just off the edge', () => {
    // 600px to the right edge is 200 units; 201 units is off it.
    const at = placeBearing({ x: 1201, y: -500 }, view);
    expect(at).toBeDefined();
    expect(at!.angle).toBeCloseTo(0, 5);
  });

  it('puts the chevron on the ring, on the bearing of the thing', () => {
    const east = placeBearing({ x: 9000, y: -500 }, view)!;
    expect(east.angle).toBeCloseTo(0, 5);
    expect(east.x).toBeCloseTo(600 + 1200 * 0.33, 5);
    expect(east.y).toBeCloseTo(400, 5);

    // Screen y runs down, as the world's does: a thing with a larger y is below.
    const south = placeBearing({ x: 1000, y: 9000 }, view)!;
    expect(south.angle).toBeCloseTo(Math.PI / 2, 5);
    expect(south.x).toBeCloseTo(600, 5);
    expect(south.y).toBeCloseTo(400 + 800 * 0.26, 5);
  });

  it('counts a world as in sight while a fair piece of its disc is on the glass', () => {
    // Its middle is 80 units past the right edge; its disc reaches 100.
    expect(placeBearing({ x: 1280, y: -500 }, view)).toBeDefined();
    expect(placeBearing({ x: 1220, y: -500, radius: 100 }, view)).toBeUndefined();
    // Only its limb showing is not in sight.
    expect(placeBearing({ x: 1290, y: -500, radius: 100 }, view)).toBeDefined();
  });

  it('keeps every chevron inside the glass', () => {
    for (let i = 0; i < 64; i++) {
      const bearing = (i / 64) * Math.PI * 2;
      const at = placeBearing(
        { x: 1000 + Math.cos(bearing) * 20_000, y: -500 + Math.sin(bearing) * 20_000 },
        view,
      )!;
      expect(at.x).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(view.width);
      expect(at.y).toBeGreaterThan(0);
      expect(at.y).toBeLessThan(view.height);
    }
  });
});

describe('the ring on a small glass', () => {
  // A phone held sideways, with the world drawn smaller on it.
  const phone: BearingView = {
    x: 0,
    y: 0,
    scale: 1.3,
    width: 734,
    height: 343,
    ring: SMALL_GLASS_RING,
  };

  it('is drawn in from the usual one, on both axes', () => {
    const usual = { ...phone, ring: undefined };
    const east = placeBearing({ x: 9000, y: 0 }, phone)!;
    const south = placeBearing({ x: 0, y: 9000 }, phone)!;
    expect(east.x).toBeCloseTo(367 + 734 * SMALL_GLASS_RING.x, 5);
    expect(south.y).toBeCloseTo(171.5 + 343 * SMALL_GLASS_RING.y, 5);
    expect(east.x).toBeLessThan(placeBearing({ x: 9000, y: 0 }, usual)!.x);
    expect(south.y).toBeLessThan(placeBearing({ x: 0, y: 9000 }, usual)!.y);
  });

  it('lies inside the band the instruments and the helm leave clear', () => {
    // The plates along the top reach 104 pixels down; the helm's bottom row
    // and the line over it begin about 115 up from the bottom edge.
    for (let i = 0; i < 64; i++) {
      const bearing = (i / 64) * Math.PI * 2;
      const at = placeBearing(
        { x: Math.cos(bearing) * 20_000, y: Math.sin(bearing) * 20_000 },
        phone,
      )!;
      expect(at.y).toBeGreaterThan(104);
      expect(at.y).toBeLessThan(343 - 110);
      // And a label a hundred and fifty pixels long, hung outward, is on the glass.
      expect(at.x).toBeGreaterThan(150);
      expect(at.x).toBeLessThan(734 - 150);
    }
  });
});

describe('separate', () => {
  it('leaves bearings that are apart where they are', () => {
    expect(separate([
      { x: 900, y: 200, west: false },
      { x: 900, y: 420, west: false },
      { x: 300, y: 200, west: true },
    ])).toEqual([0, 0, 0]);
  });

  it('steps a label off the one it would be printed over', () => {
    // Two berths in a line from the hull: one point of the ring.
    const moved = separate([
      { x: 900, y: 300, west: false },
      { x: 902, y: 301, west: false },
    ]);
    expect(moved[0]).toBe(0);
    expect(Math.abs(moved[1]!)).toBeGreaterThanOrEqual(17);
  });

  it('keeps the first where it is: the nearest is given first', () => {
    const moved = separate([
      { x: 900, y: 300, west: false },
      { x: 900, y: 300, west: false },
      { x: 900, y: 300, west: false },
    ]);
    expect(moved[0]).toBe(0);
    // Three on one bearing end up on three different rows.
    const rows = moved.map((dy) => 300 + dy);
    expect(new Set(rows).size).toBe(3);
    for (const a of rows) {
      for (const b of rows) if (a !== b) expect(Math.abs(a - b)).toBeGreaterThanOrEqual(18);
    }
  });

  it('does not move a label for one hanging the other way', () => {
    // Either side of straight up: one label reads east and one west.
    expect(separate([
      { x: 605, y: 190, west: false },
      { x: 595, y: 190, west: true },
    ])).toEqual([0, 0]);
  });

  it('nor for one well along the ring from it', () => {
    expect(separate([
      { x: 700, y: 195, west: false },
      { x: 960, y: 200, west: false },
    ])).toEqual([0, 0]);
  });
});

describe('formatRange', () => {
  it('reads to two figures', () => {
    expect(formatRange(0)).toBe('0');
    expect(formatRange(644)).toBe('640');
    expect(formatRange(1000)).toBe('1.0k');
    expect(formatRange(2449)).toBe('2.4k');
    expect(formatRange(18_400)).toBe('18k');
  });
});
