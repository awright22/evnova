import { describe, expect, it } from 'vitest';

import { formatRange, placeBearing, type BearingView } from './bearings.ts';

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

describe('formatRange', () => {
  it('reads to two figures', () => {
    expect(formatRange(0)).toBe('0');
    expect(formatRange(644)).toBe('640');
    expect(formatRange(1000)).toBe('1.0k');
    expect(formatRange(2449)).toBe('2.4k');
    expect(formatRange(18_400)).toBe('18k');
  });
});
