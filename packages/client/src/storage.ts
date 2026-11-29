/**
 * The names the client keeps things under in the browser's storage.
 *
 * Two builds of the client can be served from one address: the game played
 * against a server, and the single-player build under a folder beside it
 * (`packages/solo`). A browser's storage belongs to the address and not to
 * the folder, so the two share it. They must not share a captain. The
 * single-player build forgets the captain it is signed in as whenever its own
 * world is new, and under the same names that would be the captain a player
 * holds on the real server, whose device token is the only thing on the
 * device that proves who they are.
 *
 * So everything that is about a captain is kept under a second set of names
 * in the single-player build: the account, the provisional ticket, and the
 * notes already read. Settings are about the device, and are shared.
 *
 * This file imports nothing, so the tools that drive the client can read the
 * names from it instead of writing them out.
 */

export interface StorageKeys {
  readonly deviceToken: string;
  readonly callsign: string;
  /** The provisional ticket: which endorsements the captain has earned. */
  readonly pilotage: string;
  /** Which of the first-time notes have been read. */
  readonly hints: string;
}

/** Shared by both builds: volumes, bindings, scale and the rest of Settings. */
export const SETTINGS_KEY = 'marque.settings';

const AGAINST_A_SERVER: StorageKeys = {
  deviceToken: 'marque.deviceToken',
  callsign: 'marque.callsign',
  pilotage: 'marque.pilotage',
  hints: 'marque.hints',
};

const SINGLE_PLAYER: StorageKeys = {
  deviceToken: 'marque.solo.deviceToken',
  callsign: 'marque.solo.callsign',
  pilotage: 'marque.solo.pilotage',
  hints: 'marque.solo.hints',
};

/** The names for one build or the other. */
export function storageKeys(singlePlayer: boolean): StorageKeys {
  return singlePlayer ? SINGLE_PLAYER : AGAINST_A_SERVER;
}
