import { describe, expect, it } from 'vitest';

import { FULL_GLASS_PX, LEAST_FIT, glassFit } from './camera.ts';

describe('how large the world is drawn', () => {
  it('is full size on any glass a desktop or a tablet opens', () => {
    expect(glassFit(1920, 1080)).toBe(1);
    expect(glassFit(1366, 657)).toBe(1);
    expect(glassFit(1024, 768)).toBe(1);
    expect(glassFit(FULL_GLASS_PX, FULL_GLASS_PX)).toBe(1);
  });

  it('is smaller on a phone held sideways, by its short side', () => {
    const phone = glassFit(734, 343);
    expect(phone).toBeGreaterThan(LEAST_FIT);
    expect(phone).toBeLessThan(0.5);
    // The same glass either way up.
    expect(glassFit(343, 734)).toBe(phone);
    // And a larger phone sees the world larger.
    expect(glassFit(932, 430)).toBeGreaterThan(phone);
  });

  it('never goes below the least a hull can be read at', () => {
    expect(glassFit(480, 200)).toBe(LEAST_FIT);
  });

  it('is full size before the glass has been measured', () => {
    expect(glassFit(0, 0)).toBe(1);
    expect(glassFit(Number.NaN, 400)).toBe(1);
  });
});
