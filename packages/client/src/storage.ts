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
 * So everything that is about a captain is kept under names of its own in
 * the single-player build: the account, the provisional ticket, and the
 * notes already read. Settings are about the device, and are shared.
 *
 * The single-player build has two sets, for the same reason one step down. Its
 * world is normally kept in the browser, and the captain on the device is
 * that world's. It can also run a world that is not kept (a throwaway one,
 * asked for in the address, or any world in a browser with no storage to
 * keep it in). A captain entered in such a world must not replace the kept
 * world's captain on the device, so a world that is not kept has names of
 * its own, and they are cleared each time one starts.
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

const SINGLE_PLAYER_KEPT: StorageKeys = {
  deviceToken: 'marque.solo.deviceToken',
  callsign: 'marque.solo.callsign',
  pilotage: 'marque.solo.pilotage',
  hints: 'marque.solo.hints',
};

const SINGLE_PLAYER_UNKEPT: StorageKeys = {
  deviceToken: 'marque.solo.unkept.deviceToken',
  callsign: 'marque.solo.unkept.callsign',
  pilotage: 'marque.solo.unkept.pilotage',
  hints: 'marque.solo.unkept.hints',
};

/**
 * Whose captain a set of names holds: the one on a server, the one in the
 * single-player build's kept world, or the one in a world it is not keeping.
 */
export type CaptainStorage = 'server' | 'kept' | 'unkept';

/** The names one kind of captain is kept under. */
export function storageKeys(whose: CaptainStorage): StorageKeys {
  switch (whose) {
    case 'server':
      return AGAINST_A_SERVER;
    case 'kept':
      return SINGLE_PLAYER_KEPT;
    case 'unkept':
      return SINGLE_PLAYER_UNKEPT;
  }
}
