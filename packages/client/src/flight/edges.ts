/**
 * Presses that act once.
 *
 * Held controls are a state the frame loop samples: the turn is whatever is
 * down at that moment. These are events: a press of "come alongside" between
 * two frames has to reach the next one, once, however briefly it was down.
 * So each hand counts its presses as they happen, and the loop takes the
 * count and clears it.
 *
 * The keyboard, the pad and the on-screen helm each keep one of these, which
 * is what lets the loop ask all three the same question.
 */

/** Everything a captain can ask for with a single press. */
export const EDGES = ['cycleTarget', 'land', 'board', 'chart', 'jump'] as const;

export type Edge = (typeof EDGES)[number];

export class EdgeCounts {
  private readonly counts: Record<Edge, number> = {
    cycleTarget: 0,
    land: 0,
    board: 0,
    chart: 0,
    jump: 0,
  };

  /** One more press. */
  bump(edge: Edge): void {
    this.counts[edge] += 1;
  }

  /** How many presses since the last call. Taking them clears them. */
  take(edge: Edge): number {
    const count = this.counts[edge];
    this.counts[edge] = 0;
    return count;
  }
}

/**
 * How many times any hand asked for this since the last frame.
 *
 * Every hand is read, whatever the ones before it said. The counts clear
 * when they are taken, so stopping at the first hand that had a press would
 * leave another hand's press queued, and it would arrive a frame later as a
 * second command nobody gave.
 */
export function presses(edge: Edge, ...hands: readonly (EdgeCounts | undefined)[]): number {
  let total = 0;
  for (const hand of hands) total += hand?.take(edge) ?? 0;
  return total;
}
