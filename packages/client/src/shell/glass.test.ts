import { describe, expect, it } from 'vitest';

import { SMALL_GLASS_PX, glassIsSmall } from './glass.ts';

describe('a small glass', () => {
  it('is a phone, either way up', () => {
    expect(glassIsSmall(734, 343)).toBe(true);
    expect(glassIsSmall(932, 430)).toBe(true);
    expect(glassIsSmall(393, 659)).toBe(true);
  });

  it('is not a tablet or a desktop window', () => {
    expect(glassIsSmall(1024, 768)).toBe(false);
    expect(glassIsSmall(1366, 657)).toBe(false);
    expect(glassIsSmall(SMALL_GLASS_PX, SMALL_GLASS_PX)).toBe(false);
  });
});
