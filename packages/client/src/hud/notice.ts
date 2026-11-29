/**
 * How long a notice stays on a small glass.
 *
 * On a glass with room, a notice stands over the travel line until something
 * the captain does clears it, which in flight can be minutes: it covers
 * nothing there. A phone has no such place. Its notice goes along the top,
 * over the ticket and, when it is a long one, where the scope is, so it is
 * up for as long as it takes to read and then stands down. What it said that
 * lasts is on the instruments already: what is owed and how long there is to
 * settle it are a line of the identity plate.
 *
 * Nothing here touches the page, so it can be tested without one.
 */

/**
 * Reading time allowed per character, in milliseconds.
 *
 * Silent reading of plain English runs at about 240 words a minute, which is
 * some 45 ms a character with its spaces. A captain reading a notice is also
 * flying, so this allows half as long again.
 */
export const NOTICE_MS_PER_CHARACTER = 70;

/** The least a notice is up for, however short: long enough to be seen at all. */
export const NOTICE_LEAST_MS = 4_000;

/** And the most, however long: the longest the game writes is read by then. */
export const NOTICE_MOST_MS = 18_000;

/**
 * From this many characters a notice is a long one.
 *
 * A short notice fits between the plates and the scope in four lines or
 * fewer. A long one would run down over the hull there, so it is set wide,
 * across the top of the glass, and the scope stands down while it is read.
 */
export const NOTICE_LONG_FROM = 140;

/** How long a notice with these words stays up on a small glass. */
export function noticeLifetimeMs(text: string): number {
  return Math.min(NOTICE_MOST_MS, Math.max(NOTICE_LEAST_MS, text.length * NOTICE_MS_PER_CHARACTER));
}

/** Whether these words are a long notice. */
export function noticeIsLong(text: string): boolean {
  return text.length >= NOTICE_LONG_FROM;
}

/**
 * Whether the notice on the line has been up long enough to have been read.
 *
 * It is told the words and how many notices there have been, every time the
 * instruments are redrawn. The count is what tells the same words said twice
 * from words that are simply still there: a berth that refuses a second
 * approach refuses it in the same sentence, and the second refusal has to be
 * seen as much as the first was.
 */
export class NoticeWatch {
  private text: string | undefined;
  private count = -1;
  private since = 0;

  /** True once the notice now on the line has been up for its reading time. */
  isRead(text: string | undefined, count: number, now: number): boolean {
    if (text !== this.text || count !== this.count) {
      this.text = text;
      this.count = count;
      this.since = now;
    }
    return text !== undefined && now - this.since >= noticeLifetimeMs(text);
  }
}
