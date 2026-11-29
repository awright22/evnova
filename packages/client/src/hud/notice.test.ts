import { describe, expect, it } from 'vitest';

import {
  NOTICE_LEAST_MS,
  NOTICE_LONG_FROM,
  NOTICE_MOST_MS,
  NOTICE_MS_PER_CHARACTER,
  NoticeWatch,
  noticeIsLong,
  noticeLifetimeMs,
} from './notice.ts';

const REFUSAL = 'Too fast to be taken alongside.';
// The longest thing the game says on the notice line: a patrol's seizure.
const SEIZURE =
  'A patrol scanned your hull and took 12 Leaf: in the Home Roads that is Kessler & '
  + "Daughters' to carry, and yours only with their good standing. The Prize Court has "
  + 'entered 108 marks against you, and allows two minutes to settle it alongside before it '
  + 'posts you.';

describe('how long a notice stays on a small glass', () => {
  it('gives a short one long enough to be seen at all', () => {
    expect(REFUSAL.length * NOTICE_MS_PER_CHARACTER).toBeLessThan(NOTICE_LEAST_MS);
    expect(noticeLifetimeMs(REFUSAL)).toBe(NOTICE_LEAST_MS);
    expect(noticeLifetimeMs('')).toBe(NOTICE_LEAST_MS);
  });

  it('gives a longer one longer, by what there is to read', () => {
    const text = 'x'.repeat(100);
    expect(noticeLifetimeMs(text)).toBe(100 * NOTICE_MS_PER_CHARACTER);
    expect(noticeLifetimeMs(text)).toBeGreaterThan(noticeLifetimeMs(REFUSAL));
  });

  it('gives the longest the game writes its reading time, and nothing more than the most', () => {
    // At the pace the figure is taken from, the seizure is read with time to spare.
    const atReadingPace = SEIZURE.length * 45;
    expect(noticeLifetimeMs(SEIZURE)).toBeGreaterThan(atReadingPace);
    expect(noticeLifetimeMs(SEIZURE)).toBeLessThanOrEqual(NOTICE_MOST_MS);
    expect(noticeLifetimeMs('x'.repeat(5_000))).toBe(NOTICE_MOST_MS);
  });

  it('calls a notice long from where it would run down over the hull', () => {
    expect(noticeIsLong(REFUSAL)).toBe(false);
    expect(noticeIsLong('x'.repeat(NOTICE_LONG_FROM - 1))).toBe(false);
    expect(noticeIsLong('x'.repeat(NOTICE_LONG_FROM))).toBe(true);
    expect(noticeIsLong(SEIZURE)).toBe(true);
  });
});

describe('watching a notice', () => {
  it('has nothing to have read when the line is empty', () => {
    const watch = new NoticeWatch();
    expect(watch.isRead(undefined, 0, 0)).toBe(false);
    expect(watch.isRead(undefined, 0, 1_000_000)).toBe(false);
  });

  it('calls a notice read once it has been up for its reading time, and not before', () => {
    const watch = new NoticeWatch();
    const life = noticeLifetimeMs(REFUSAL);
    expect(watch.isRead(REFUSAL, 1, 5_000)).toBe(false);
    expect(watch.isRead(REFUSAL, 1, 5_000 + life - 1)).toBe(false);
    expect(watch.isRead(REFUSAL, 1, 5_000 + life)).toBe(true);
    // And it stays read for as long as the same notice is on the line.
    expect(watch.isRead(REFUSAL, 1, 5_000 + life * 10)).toBe(true);
  });

  it('starts again for different words', () => {
    const watch = new NoticeWatch();
    const life = noticeLifetimeMs(REFUSAL);
    watch.isRead(REFUSAL, 1, 0);
    expect(watch.isRead(REFUSAL, 1, life)).toBe(true);
    expect(watch.isRead('No course is plotted.', 2, life)).toBe(false);
  });

  it('starts again for the same words said a second time', () => {
    // A berth that refuses a second approach refuses it in the same sentence.
    const watch = new NoticeWatch();
    const life = noticeLifetimeMs(REFUSAL);
    watch.isRead(REFUSAL, 1, 0);
    expect(watch.isRead(REFUSAL, 1, life)).toBe(true);
    expect(watch.isRead(REFUSAL, 2, life + 100)).toBe(false);
    expect(watch.isRead(REFUSAL, 2, life + 100 + life)).toBe(true);
  });

  it('starts again when a notice comes back after the line was cleared', () => {
    const watch = new NoticeWatch();
    const life = noticeLifetimeMs(REFUSAL);
    watch.isRead(REFUSAL, 1, 0);
    expect(watch.isRead(REFUSAL, 1, life)).toBe(true);
    expect(watch.isRead(undefined, 1, life + 50)).toBe(false);
    expect(watch.isRead(REFUSAL, 1, life + 100)).toBe(false);
  });
});
