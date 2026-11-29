/**
 * Server definition.
 *
 * Kept separate from `main.ts` so tests and tools can import the room map
 * without starting a listener.
 */

import { defineRoom, defineServer } from '@colyseus/core';

import { openWorld } from './world/open.ts';

import { config } from './config.ts';
import { routes } from './routes.ts';
import { SystemRoom } from './rooms/SystemRoom.ts';
import { RangeRoom } from './rooms/RangeRoom.ts';
import { wireWorldToRooms } from './rooms/wiring.ts';

// The world is opened before anything is defined that might ask for it: the
// configured database, on the wall clock. Then its clock is connected to the
// rooms.
openWorld();
wireWorldToRooms();

export const server = defineServer({
  rooms: {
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
     * definition — a captain is trying a hull out, not holding a fight
     * somebody else can wander into. Each join creates its own.
     */
    range: defineRoom(RangeRoom),
  },

  routes,

  /**
   * Origin allowlist. Empty means any origin, which is only ever the case in
   * local development: production config always names the client's origin.
   */
  ...(config.allowedOrigins.length > 0
    ? {
        verifyClient: (info: { origin?: string }) =>
          typeof info.origin === 'string' && config.allowedOrigins.includes(info.origin),
      }
    : {}),
});

export type GameServer = typeof server;
