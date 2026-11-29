/**
 * Server configuration, read once from the environment and validated.
 *
 * Nothing else in the server reads `process.env` directly: a missing or
 * malformed value fails at startup with a readable message rather than
 * surfacing as a strange runtime error later.
 *
 * The single-player build runs this server in a browser, where there is no
 * process to have an environment. It puts the same settings, under the same
 * names, on `globalThis.MARQUE_SETTINGS` before the server's modules load, and
 * they are read from there instead.
 */

import { z } from 'zod';

import { content } from '@marque/shared';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(2567),

  /** Shared invite code required to create an account. Empty disables the gate. */
  INVITE_CODE: z.string().default(''),

  /**
   * Comma-separated list of origins allowed to connect. Empty allows any
   * origin, which is the right default for local development only.
   */
  ALLOWED_ORIGINS: z.string().default(''),

  /** SQLite file, or any connection string the database layer understands. */
  DATABASE_URL: z.string().default('./data/marque.db'),

  /** Comma-separated callsigns granted admin rights. */
  ADMIN_CALLSIGNS: z.string().default(''),

  /** Marks a new captain starts with. */
  STARTING_MARKS: z.coerce.number().int().nonnegative().default(2500),

  /** System a new captain wakes in. */
  /** Empty takes the opening system from content, which is the usual case. */
  STARTING_SYSTEM: z.string().default(''),

  /**
   * How much faster the economy runs than the clock.
   *
   * 1 in production. The soak sets it high so a month of drift and freight
   * happens in minutes: the spec asks for a soak at accelerated time, and
   * the alternative is a run that proves only that a brand-new world sits
   * exactly at its targets, which it does by construction.
   *
   * It scales elapsed time, not the tick rate, so the world moves the same
   * distance however often the timer fires.
   */
  ECONOMY_TIME_SCALE: z.coerce.number().positive().default(1),

  /** Where daily snapshots are written. */
  SNAPSHOT_DIR: z.string().default('./data/snapshots'),

  /** Daily snapshots to keep. */
  SNAPSHOT_KEEP: z.coerce.number().int().positive().default(7),
});

declare global {
  /** Settings for a server with no process environment. See the note above. */
  var MARQUE_SETTINGS: Record<string, string | undefined> | undefined;
}

const parsed = schema.safeParse(globalThis.MARQUE_SETTINGS ?? process.env);

if (!parsed.success) {
  const lines = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Invalid server configuration:\n${lines.join('\n')}`);
}

const env = parsed.data;

export const config = {
  nodeEnv: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  port: env.PORT,
  inviteCode: env.INVITE_CODE,
  allowedOrigins: env.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
  databaseUrl: env.DATABASE_URL,
  adminCallsigns: env.ADMIN_CALLSIGNS.split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name.length > 0),
  startingMarks: env.STARTING_MARKS,
  startingSystem: env.STARTING_SYSTEM || content().tuning.start.system,
  economyTimeScale: env.ECONOMY_TIME_SCALE,
  snapshotDir: env.SNAPSHOT_DIR,
  snapshotKeep: env.SNAPSHOT_KEEP,
} as const;

export type Config = typeof config;

/** In `ADMIN_CALLSIGNS`, the entry that names every captain. */
const EVERY_CAPTAIN = '*';

/**
 * Whether a callsign has admin rights.
 *
 * A lone `*` in `ADMIN_CALLSIGNS` gives them to every captain. That is for a
 * world with one captain in it, which is what the single-player build is; a
 * callsign cannot contain the character, so it can never name somebody.
 */
export function isAdminCallsign(callsign: string): boolean {
  const key = callsign.trim().toLowerCase();
  return config.adminCallsigns.includes(EVERY_CAPTAIN) || config.adminCallsigns.includes(key);
}
