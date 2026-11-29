/**
 * What the page and the server say to each other in the single-player build.
 *
 * The single-player build runs the game server inside the browser, in a Web
 * Worker, and gives the client a connection to it that never touches the
 * network. The client is not changed for this: it still makes HTTP requests
 * and opens a WebSocket, to an address that cannot exist (`SOLO_HOST`), and
 * both are caught on the page and handed to a `SoloLink`.
 *
 * This file has no imports, so the page can use it without pulling the server
 * into its bundle.
 */

/**
 * The host the single-player client is built to talk to.
 *
 * `.invalid` is reserved and can never resolve, so if the page-side hook is
 * ever missing the client fails to connect and says so, instead of quietly
 * reaching some real machine.
 */
export const SOLO_HOST = 'solo.invalid';

/** An HTTP request, reduced to what can cross to a worker. */
export interface LinkRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: string | undefined;
}

/** And its answer. */
export interface LinkResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

/** What a socket's owner is told. */
export interface SocketEvents {
  open(): void;
  message(data: ArrayBuffer): void;
  close(code: number, reason: string): void;
}

/** What a socket's owner can do with it. */
export interface SocketHandle {
  send(data: ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
}

/**
 * A way to reach the server, wherever it is running.
 *
 * In the browser this is a Web Worker behind `postMessage`. In the tests it is
 * the host in the same process. The page-side code cannot tell which.
 */
export interface SoloLink {
  http(request: LinkRequest): Promise<LinkResponse>;
  open(url: string, on: SocketEvents): SocketHandle;
}

/** How the world a single-player session runs in is set up. All optional. */
export interface SoloOptions {
  /** Marks a new captain starts with, for trying things that cost a lot. */
  readonly startingMarks?: number;
  /** How much faster than the clock the economy runs. */
  readonly timeScale?: number;
  /**
   * False for a throwaway world: made new, kept nowhere, gone when the page
   * closes. The world already kept in the browser is neither read nor
   * written, so it is still there on the next ordinary visit.
   */
  readonly keep?: boolean;
}

/**
 * Whether the world outlives the page, and if not, why not.
 *
 * `kept`: written to the browser's storage as it changes.
 * `throwaway`: not kept, because that was asked for.
 * `nowhere`: not kept, because the browser gives the page no storage to keep
 * it in. Some do in private windows, and in frames they do not trust.
 */
export type Keeping = 'kept' | 'throwaway' | 'nowhere';

/**
 * Why the world could not be started.
 *
 * `open-elsewhere`: another tab already has this browser's world open. Two
 * servers saving over one another would each undo the other's progress, so
 * the second one does not start.
 *
 * `unsupported`: the browser, or the frame the page is shown in, will not run
 * a part the world needs: the worker itself, or WebAssembly for its database.
 * Nothing the player does on the page changes that.
 *
 * `broken`: anything else, with the error's text. The usual cause is a saved
 * world this build cannot read, which starting a new world gets past.
 */
export type SoloFailure = 'open-elsewhere' | 'unsupported' | 'broken';

/** The world could not be started, and why. */
export class SoloError extends Error {
  constructor(
    readonly reason: SoloFailure,
    message: string,
  ) {
    super(message);
    this.name = 'SoloError';
  }
}

// --- Messages between the page and the worker --------------------------------

export type ToWorker =
  | { readonly kind: 'boot'; readonly options: SoloOptions }
  | { readonly kind: 'http'; readonly id: number; readonly request: LinkRequest }
  | { readonly kind: 'open'; readonly socket: number; readonly url: string }
  | { readonly kind: 'data'; readonly socket: number; readonly data: ArrayBuffer }
  | { readonly kind: 'close'; readonly socket: number; readonly code: number; readonly reason: string }
  | { readonly kind: 'save'; readonly id: number }
  | { readonly kind: 'erase'; readonly id: number };

export type FromWorker =
  | { readonly kind: 'ready'; readonly restored: boolean; readonly keeping: Keeping }
  | { readonly kind: 'failed'; readonly reason: SoloFailure; readonly message: string }
  | { readonly kind: 'http'; readonly id: number; readonly response: LinkResponse }
  | { readonly kind: 'opened'; readonly socket: number }
  | { readonly kind: 'data'; readonly socket: number; readonly data: ArrayBuffer }
  | { readonly kind: 'closed'; readonly socket: number; readonly code: number; readonly reason: string }
  | { readonly kind: 'done'; readonly id: number; readonly error?: string }
  /** The world has just been written to the browser's storage, whoever asked. */
  | { readonly kind: 'kept' };
