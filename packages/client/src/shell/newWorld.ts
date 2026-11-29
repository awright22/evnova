/**
 * Starting the single-player world over.
 *
 * Only the single-player build has a world of its own to start over. Against
 * a server the world is the server's, and nothing here is reachable.
 */

import { forgetAccount } from '../game/account.ts';
import type { SoloWorld } from '../solo.ts';

import { forgetHints, forgetPilotage } from './pilotage.ts';

/**
 * Throw the saved world away and begin again from nothing.
 *
 * What goes with it is everything on this device that was about that world:
 * the captain it was signed in as, who will not exist in the new one, and the
 * provisional ticket and the notes already read, so that the new captain is
 * shown them as a new captain is. Settings stay. They are about the device.
 *
 * The page is reloaded, because the running world is still the old one.
 */
export async function startNewWorld(world: SoloWorld): Promise<void> {
  await world.startOver();
  forgetAccount();
  forgetPilotage();
  forgetHints();
  window.location.reload();
}
