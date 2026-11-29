/**
 * Connect the world's clock to the rooms.
 *
 * The Bourse moves on the world's own clock and not on a captain's action, so
 * the rooms are told when it has. Patrols look at the traffic, and worked rock
 * grows back, on the cadence the economy moves on. The world does not know
 * about rooms and the rooms do not know about each other, so the connection is
 * made here, once, by whichever entry point started the world: the server's
 * (`server.ts`) or the single-player build's.
 */

import { world } from '../world/World.ts';

import { refreshEveryBourse, regrowEveryBelt, scanEveryLane } from './SystemRoom.ts';

export function wireWorldToRooms(): void {
  world().onBourseTick = (_dividends, book, paid) => {
    refreshEveryBourse(book, paid);
  };

  world().onEconomyTick = (hours) => {
    scanEveryLane();
    regrowEveryBelt(hours);
  };
}
