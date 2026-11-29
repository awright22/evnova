/**
 * The server's end of a connection that never leaves the process.
 *
 * A Colyseus room talks to each client through a small object: it calls
 * `raw()` to send bytes and listens on the client's socket (`ref`) for
 * `message` and `close`. The library's own transports wrap a WebSocket in
 * that object. This one wraps nothing: bytes go straight to whoever is on the
 * other end, in this process or across a `postMessage`.
 *
 * `LoopbackClient` follows `WebSocketClient` in `@colyseus/ws-transport`
 * member for member, because the room code reads several of them by name.
 */

import { EventEmitter } from 'events';

import {
  ClientState,
  Protocol,
  enqueueClientRaw,
  getMessageBytes,
  type Client,
  type ISendOptions,
} from '@colyseus/core';

/** WebSocket's own numbers for a socket's state. */
const OPEN = 1;
const CLOSED = 3;

/** Bytes as the library hands them over: a Node buffer or a typed array. */
type Bytes = Uint8Array | ArrayBuffer;

/** A copy that owns its memory. */
function own(data: Bytes): Uint8Array {
  // The library builds many frames in one scratch buffer and sends a view of
  // it. The view is only good until the next frame is built, and delivery
  // here is never in the same turn, so every frame is copied on the way out.
  //
  // By constructing a new array, and not with `slice()`: what arrives is a
  // Node `Buffer`, whose `slice` returns another view of the same memory.
  // The first version of this sent the client all 8,192 bytes of the scratch
  // buffer for a handshake a few bytes long.
  return new Uint8Array(data instanceof Uint8Array ? data : new Uint8Array(data));
}

/**
 * The socket a room listens on.
 *
 * Emits `message` with the bytes and `close` with the code, as the `ws`
 * package's socket does, and takes `send` and `close` the same way.
 */
export class LoopbackSocket extends EventEmitter {
  readyState: number = OPEN;

  constructor(
    /** Bytes for the far end. */
    private readonly deliver: (data: Uint8Array) => void,
    /** The room closed the connection. */
    private readonly hangUp: (code: number, reason: string) => void,
  ) {
    super();
  }

  send(data: Bytes, _options?: unknown, done?: (error?: Error) => void): void {
    if (this.readyState !== OPEN) {
      done?.(new Error('the connection is closed'));
      return;
    }
    this.deliver(own(data));
    done?.();
  }

  /** Close from the room's side: tell the far end, then the room's own listeners. */
  close(code = 1000, reason: unknown = ''): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.hangUp(code, typeof reason === 'string' ? reason : '');
    this.emit('close', code);
  }

  /** Bytes from the far end. */
  receive(data: Uint8Array): void {
    if (this.readyState !== OPEN) return;
    this.emit('message', data);
  }

  /** The far end closed the connection. */
  dropped(code: number): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.emit('close', code);
  }
}

/** What a room holds for one connected client. */
export class LoopbackClient {
  readonly id: string;
  readonly sessionId: string;
  state: number = ClientState.JOINING;
  ref: LoopbackSocket;

  // Read and written by the room, by these names.
  _enqueuedMessages: Uint8Array[] | undefined = [];
  _numMessagesLastSecond = 0;
  _messageCountResetsAt = 0;
  _lastMessageTime = 0;

  constructor(sessionId: string, ref: LoopbackSocket) {
    this.id = sessionId;
    this.sessionId = sessionId;
    this.ref = ref;
  }

  sendBytes(type: string | number, bytes: Uint8Array, options?: ISendOptions): void {
    this.enqueueRaw(getMessageBytes.raw(Protocol.ROOM_DATA_BYTES, type, undefined, bytes), options);
  }

  send(type: string | number, message?: unknown, options?: ISendOptions): void {
    this.enqueueRaw(getMessageBytes.raw(Protocol.ROOM_DATA, type, message), options);
  }

  enqueueRaw(data: Uint8Array, options?: ISendOptions): void {
    enqueueClientRaw(this as unknown as Parameters<typeof enqueueClientRaw>[0], data, options);
  }

  raw(data: Uint8Array, _options?: ISendOptions, done?: (error?: Error) => void): void {
    this.ref.send(data, undefined, done);
  }

  // A real socket batches its writes between these two. There is nothing to
  // batch here: every frame is its own delivery.
  cork(): void {}
  uncork(): void {}

  error(code: number, message = '', done?: (error?: Error) => void): void {
    this.raw(getMessageBytes[Protocol.ERROR](code, message), undefined, done);
  }

  get readyState(): number {
    return this.ref.readyState;
  }

  leave(code?: number, data?: string): void {
    this.ref.close(code, data);
  }

  close(code?: number, data?: string): void {
    this.leave(code, data);
  }

  toJSON(): { sessionId: string; readyState: number } {
    return { sessionId: this.sessionId, readyState: this.readyState };
  }
}

/** A `LoopbackClient`, as the library's functions want it typed. */
export function asClient(client: LoopbackClient): Client {
  return client as unknown as Client;
}
