/**
 * The rooms the game has, by the names clients ask for them by.
 *
 * In a file of their own so that both ways of running the server define the
 * same rooms: the server proper (`server.ts`) and the single-player build,
 * which runs these rooms in a browser.
 */

import { defineRoom } from '@colyseus/core';

import { RangeRoom } from './RangeRoom.ts';
import { SystemRoom } from './SystemRoom.ts';

export const ROOMS = {
  /**
   * One room per system.
   *
   * Matched on `systemId`, so a captain joins the room for the system their
   * row says they are in. Without the filter, `joinOrCreate` matches any
   * live room of this name: a captain bound for Parity could be put into
   * whichever system happened to have a room open, and since persisting a
   * captain writes the room's system back to their row, that silently moved
   * them across the galaxy.
   */
  system: defineRoom(SystemRoom).filterBy(['systemId']),

  /**
   * The range: one captain, one draught, no books.
   *
   * Not filtered and capped at one client, because a range is private by
   * definition: a captain is trying a hull out, not holding a fight somebody
   * else can wander into. Each join creates its own.
   */
  range: defineRoom(RangeRoom),
};
