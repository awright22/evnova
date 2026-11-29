import { describe, expect, it } from 'vitest';

import { EDGES, EdgeCounts, presses } from './edges.ts';

describe('presses that act once', () => {
  it('counts each kind on its own and clears it when taken', () => {
    const hand = new EdgeCounts();
    hand.bump('land');
    hand.bump('land');
    hand.bump('chart');

    expect(hand.take('land')).toBe(2);
    expect(hand.take('land')).toBe(0);
    expect(hand.take('chart')).toBe(1);
    for (const edge of EDGES) expect(hand.take(edge), edge).toBe(0);
  });

  it('adds up every hand, and takes from all of them', () => {
    const keyboard = new EdgeCounts();
    const pad = new EdgeCounts();
    const touch = new EdgeCounts();
    keyboard.bump('jump');
    pad.bump('jump');
    touch.bump('jump');

    expect(presses('jump', keyboard, pad, touch)).toBe(3);
    // The point of reading them all: a press on the pad is not left queued
    // because the keyboard also fired this frame, to arrive a frame later
    // as a second command nobody gave.
    expect(pad.take('jump')).toBe(0);
    expect(touch.take('jump')).toBe(0);
  });

  it('passes over a hand that is not there', () => {
    const keyboard = new EdgeCounts();
    keyboard.bump('board');
    expect(presses('board', keyboard, undefined)).toBe(1);
    expect(presses('board', undefined)).toBe(0);
  });
});
