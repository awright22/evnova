/**
 * Server definition.
 *
 * Kept separate from `main.ts` so tests and tools can import the room map
 * without starting a listener.
 */

import { defineServer } from '@colyseus/core';

import { openWorld } from './world/open.ts';

import { config } from './config.ts';
import { routes } from './routes.ts';
import { ROOMS } from './rooms/definitions.ts';
import { wireWorldToRooms } from './rooms/wiring.ts';

// The world is opened before anything is defined that might ask for it: the
// configured database, on the wall clock. Then its clock is connected to the
// rooms.
openWorld();
wireWorldToRooms();

export const server = defineServer({
  rooms: ROOMS,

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
