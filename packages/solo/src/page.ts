/**
 * The page's side of the single-player link.
 *
 * The client reaches its server with `fetch` and a `WebSocket`. In the
 * single-player build both are replaced, for one host only, with versions
 * that hand the request to a `SoloLink`. Every other address goes to the real
 * `fetch` and the real `WebSocket`, untouched.
 *
 * Replacing the two globals is deliberate. The alternative was to teach the
 * client about a second kind of connection, and the point of this build is to
 * test the client that ships: the same join, the same messages, the same
 * prediction, with the network taken out from under it.
 *
 * No server code is imported here.
 */

import { SOLO_HOST, type LinkRequest, type SoloLink, type SocketHandle } from './protocol.ts';

const CONNECTING = 0;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;

/** Whether an address is the single-player server's. */
export function isSolo(url: string | URL): boolean {
  try {
    return new URL(String(url)).hostname === SOLO_HOST;
  } catch {
    return false;
  }
}

/** The address a `fetch` was asked for, whichever of its three forms it came in. */
function addressOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

/** A `fetch` that asks the link. Covers what the client and the SDK send. */
export function soloFetch(link: SoloLink): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = addressOf(input);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();

    const headers: Record<string, string> = {};
    new Headers(init?.headers ?? request?.headers).forEach((value, key) => {
      headers[key] = value;
    });

    let body: string | undefined;
    if (init?.body !== undefined && init.body !== null) {
      if (typeof init.body !== 'string') {
        throw new TypeError('the single-player link carries text bodies only');
      }
      body = init.body;
    } else if (request && method !== 'GET' && method !== 'HEAD') {
      body = await request.text();
    }

    const sent: LinkRequest = { method, url, headers, body };
    const answer = await link.http(sent);
    // A body is not allowed on these statuses, and `Response` throws if given one.
    const empty = answer.status === 204 || answer.status === 205 || answer.status === 304;
    return new Response(empty ? null : answer.body, {
      status: answer.status,
      headers: answer.headers,
    });
  };
}

/**
 * The part of `WebSocket` the Colyseus client uses, over the link.
 *
 * It sets `binaryType`, assigns the four `on…` handlers, calls `send` and
 * `close`, and reads `readyState`. Nothing here is a general WebSocket.
 */
export function soloWebSocket(link: SoloLink): new (url: string | URL) => WebSocket {
  class SoloSocket {
    static readonly CONNECTING = CONNECTING;
    static readonly OPEN = OPEN;
    static readonly CLOSING = CLOSING;
    static readonly CLOSED = CLOSED;
    readonly CONNECTING = CONNECTING;
    readonly OPEN = OPEN;
    readonly CLOSING = CLOSING;
    readonly CLOSED = CLOSED;

    readonly url: string;
    readonly protocol = '';
    readonly extensions = '';
    readonly bufferedAmount = 0;
    binaryType: BinaryType = 'arraybuffer';
    readyState: number = CONNECTING;

    onopen: ((event: Event) => void) | null = null;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onclose: ((event: CloseEvent) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;

    private readonly handle: SocketHandle;

    constructor(url: string | URL) {
      this.url = String(url);
      this.handle = link.open(this.url, {
        open: () => {
          if (this.readyState !== CONNECTING) return;
          this.readyState = OPEN;
          this.onopen?.({ type: 'open', target: this } as unknown as Event);
        },
        message: (data) => {
          if (this.readyState !== OPEN) return;
          this.onmessage?.({ type: 'message', data, target: this } as unknown as MessageEvent);
        },
        close: (code, reason) => this.finish(code, reason),
      });
    }

    send(data: string | ArrayBufferLike | ArrayBufferView): void {
      if (this.readyState !== OPEN) {
        throw new DOMException('the socket is not open', 'InvalidStateError');
      }
      if (typeof data === 'string') {
        throw new TypeError('the single-player link carries binary frames only');
      }
      this.handle.send(data as ArrayBuffer | ArrayBufferView);
    }

    close(code = 1000, reason = ''): void {
      if (this.readyState === CLOSING || this.readyState === CLOSED) return;
      this.readyState = CLOSING;
      this.handle.close(code, reason);
      // A real socket reports its own close after the handshake with the far
      // end. Here the far end is told and the close is reported on the next
      // turn, which keeps the order a caller sees: `close()` returns first.
      queueMicrotask(() => this.finish(code, reason));
    }

    private finish(code: number, reason: string): void {
      if (this.readyState === CLOSED) return;
      this.readyState = CLOSED;
      this.onclose?.({
        type: 'close',
        code,
        reason,
        wasClean: true,
        target: this,
      } as unknown as CloseEvent);
    }

    // The Colyseus client assigns the `on…` properties and adds no listeners.
    // These are here so that code which does is told, not silently ignored.
    addEventListener(): void {
      throw new Error('the single-player socket takes on… handlers, not listeners');
    }
    removeEventListener(): void {
      // Nothing was ever added.
    }
    dispatchEvent(): boolean {
      return false;
    }
  }

  return SoloSocket as unknown as new (url: string | URL) => WebSocket;
}

/**
 * Put the link in front of `fetch` and `WebSocket` for the single-player host.
 *
 * Must run before the Colyseus client's module is evaluated: that module
 * keeps its own reference to `WebSocket` from the moment it loads.
 */
export function installSolo(link: SoloLink, scope: typeof globalThis = globalThis): void {
  const realFetch = scope.fetch?.bind(scope);
  const viaLink = soloFetch(link);
  scope.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (isSolo(addressOf(input))) return viaLink(input, init);
    if (!realFetch) throw new Error('there is no fetch here for anything but the single-player server');
    return realFetch(input, init);
  };

  const RealSocket = scope.WebSocket;
  const Solo = soloWebSocket(link);
  // A function and not an arrow, so that it can be called with `new`. The
  // statics are copied because the client compares `readyState` to them.
  const Chosen = function (url: string | URL, protocols?: string | string[]) {
    if (isSolo(url)) return new Solo(url);
    if (!RealSocket) throw new Error('there is no WebSocket here for anything but the single-player server');
    return new RealSocket(url, protocols);
  } as unknown as typeof WebSocket;
  Object.assign(Chosen, { CONNECTING, OPEN, CLOSING, CLOSED });
  scope.WebSocket = Chosen;
}
