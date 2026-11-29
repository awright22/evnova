/**
 * The single-player build, as far as the client knows about it.
 *
 * The game is normally played against a server on another machine. There is
 * also a build that runs that server inside the page, for testing without
 * one (`packages/solo`). The client is the same in both: it makes the same
 * requests to the same address and cannot tell where they are answered.
 *
 * The two things it does need to know are written here. Whether the world is
 * the one in this browser, so that it can say so and offer to start it over.
 * And whether that world failed to start, so that it can say why instead of
 * reporting a server it cannot reach.
 *
 * The single-player build's entry point registers its world before it loads
 * the rest of the client. In the ordinary build nothing does, and
 * `soloWorld()` is undefined.
 */

/** Why the world in this browser could not be started. */
export type SoloFailure =
  /** Another tab has it open. Two would save over each other. */
  | 'open-elsewhere'
  /** Anything else. Usually a saved world this build cannot read. */
  | 'broken';

export interface SoloStart {
  /** True when a world saved on an earlier visit was found and loaded. */
  readonly restored: boolean;
}

export interface SoloWorld {
  /**
   * Settles when the world has started or failed to.
   *
   * Rejects with an error whose `reason` is a `SoloFailure`. Nothing has to
   * wait for it before using the game: requests made early are answered once
   * the world is up.
   */
  readonly ready: Promise<SoloStart>;
  /**
   * Throw the saved world away.
   *
   * The running one is not touched. Reload the page afterwards and a new world
   * is made. The caller also has to forget the captain this device was signed
   * in as, because the new world has no such captain.
   */
  startOver(): Promise<void>;
}

/** How the world's start is going, as the shell keeps it. */
export type SoloStatus =
  | { readonly kind: 'starting' }
  | { readonly kind: 'up'; readonly restored: boolean }
  | { readonly kind: 'failed'; readonly reason: SoloFailure; readonly detail: string };

let world: SoloWorld | undefined;

/** Called once, by the single-player build's entry point. */
export function registerSoloWorld(registered: SoloWorld): void {
  world = registered;
}

/** The world in this browser, or undefined when the game is played against a server. */
export function soloWorld(): SoloWorld | undefined {
  return world;
}

/** The reason on an error from `SoloWorld.ready`, or `broken` if it carries none. */
export function soloFailureOf(error: unknown): SoloFailure {
  const reason = (error as { reason?: unknown } | null)?.reason;
  return reason === 'open-elsewhere' ? 'open-elsewhere' : 'broken';
}
