/**
 * Open the world for the server as it runs on a machine: the configured
 * SQLite file, and the wall clock.
 *
 * In a file of its own because it is the one place that names the database
 * driver. The world, its services and the rooms are written against
 * `db/store.ts`, which is what lets the single-player build run them in a
 * browser on a different one.
 */

import { config } from '../config.ts';
import { openStore } from '../db/index.ts';

import { SYSTEM_CLOCK, World, setWorld } from './World.ts';

/** Open the configured database and make its world the process's world. */
export function openWorld(): World {
  const opened = new World(SYSTEM_CLOCK, openStore(config.databaseUrl));
  setWorld(opened);
  return opened;
}
