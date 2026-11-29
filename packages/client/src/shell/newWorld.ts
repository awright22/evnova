/**
 * A new world in the single-player build, and what it means for the device.
 *
 * Only the single-player build has a world of its own. Against a server the
 * world is the server's, and nothing here is reachable.
 */

import { forgetAccount } from '../game/account.ts';
import type { SoloWorld } from '../solo.ts';

import { forgetHints, forgetPilotage } from './pilotage.ts';

/**
 * Forget the captain this device was signed in as, and what they had learned.
 *
 * Called whenever the world that has come up is a new one. A new world has no
 * captains in it, so the one on the device belonged to a world that is gone:
 * offering to take them back would end in a refusal. The provisional ticket
 * and the notes already read go with them, so that the next captain is shown
 * them as a new captain is. Settings stay. They are about the device.
 */
export function forgetCaptain(): void {
  forgetAccount();
  forgetPilotage();
  forgetHints();
}

/**
 * Throw the kept world away and begin again from nothing.
 *
 * The page is reloaded, because the running world is still the old one. The
 * world that comes up after the reload is new, and the shell forgets the old
 * captain when it sees that, as it does for any new world.
 */
export async function startNewWorld(world: SoloWorld): Promise<void> {
  await world.startOver();
  window.location.reload();
}
