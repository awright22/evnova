/**
 * The hull a lane has just taken.
 *
 * A jump changes rooms, and the flight view — the only thing that knows what
 * the captain's own hull looks like and which way it was pointing — is gone
 * before the lane view opens. The flight loop leaves this note while the
 * drive spools, and the lane view reads it. It describes a picture and
 * nothing else: no state of the game is kept here.
 */

import type { Blueprint } from '@marque/shared';

import type { Allegiance } from '../hull/hullArt.ts';

export interface TakenHull {
  readonly blueprint: Blueprint;
  readonly dress: Allegiance;
  /** Which way it was pointing when the lane took it, radians. */
  readonly heading: number;
}

let taken: TakenHull | undefined;

export function hullTaken(next: TakenHull): void {
  taken = next;
}

export function lastHullTaken(): TakenHull | undefined {
  return taken;
}
