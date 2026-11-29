/**
 * The game server without a network.
 *
 * Runs the same rooms, matchmaking and HTTP routes as the server proper, in
 * whatever process it is started in, and answers through function calls
 * instead of a listening port. The single-player build starts it in a Web
 * Worker; the tests start it in Node.
 *
 * It does not use the library's `Server` class. That class exists to bind a
 * port, load a transport and handle process signals, and none of the three
 * means anything here. The pieces under it are public and are used directly:
 * the matchmaker, the room definitions, the router, and the function that
 * joins a connected client to a room.
 *
 * The world has to be open before `startHost` is called (`setWorld`), because
 * which database it runs on is the caller's business.
 */

import {
  CloseCode,
  connectClientToRoom,
  createAuthContext,
  matchMaker,
  registerRoomDefinitions,
} from '@colyseus/core';
import { getTransport, setTransport, Transport } from '@colyseus/core/Transport';
import { getDefaultRouter } from '@colyseus/core/router/default_routes';

import { ROOMS } from '@marque/server/src/rooms/definitions.ts';
import { wireWorldToRooms } from '@marque/server/src/rooms/wiring.ts';
import { routes } from '@marque/server/src/routes.ts';
import { world } from '@marque/server/src/world/World.ts';

import { LoopbackClient, LoopbackSocket, asClient } from './loopback.ts';
import type { LinkRequest, LinkResponse, SoloLink, SocketEvents, SocketHandle } from './protocol.ts';

/** A transport that carries nothing: the matchmaking route only asks whether one exists. */
class NoNetwork extends Transport {
  listen(): this {
    return this;
  }
  shutdown(): void {}
  simulateLatency(): void {}
}

export interface Host extends SoloLink {
  /** Stop the rooms and the world's timers, and write what is unwritten. */
  stop(): Promise<void>;
}

let running: Host | undefined;

/**
 * Start the rooms and the routes on the world that is already open.
 *
 * One host to a process: the matchmaker and the room registry it uses are
 * the library's module state, so a second one would be the same one.
 */
export async function startHost(): Promise<Host> {
  if (running) return running;

  // The world's clock drives the Bourse, the patrols' scans and the belts.
  wireWorldToRooms();
  world().start();

  await matchMaker.setup();
  registerRoomDefinitions(ROOMS);
  await matchMaker.accept();

  if (!getTransport()) setTransport(new NoNetwork());

  // The game's own routes and the library's matchmaking route, in one router,
  // as the server proper has them.
  const router = routes.extend({ ...getDefaultRouter().endpoints });

  const http = async (request: LinkRequest): Promise<LinkResponse> => {
    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const answer = await router.handler(
      new Request(request.url, {
        method: request.method,
        headers: request.headers,
        ...(hasBody && request.body !== undefined ? { body: request.body } : {}),
      }),
    );
    const headers: Record<string, string> = {};
    answer.headers.forEach((value, key) => {
      headers[key] = value;
    });
    return { status: answer.status, headers, body: await answer.text() };
  };

  const open = (url: string, on: SocketEvents): SocketHandle => {
    const socket = new LoopbackSocket(
      // Never in the same turn as the send: a room must not find its own
      // message answered before the call that sent it has returned.
      (data) => queueMicrotask(() => on.message(data.buffer as ArrayBuffer)),
      (code, reason) => queueMicrotask(() => on.close(code, reason)),
    );

    // Open first, then join. A real socket is open on the client before its
    // server has heard of it, and the room sends its handshake during the
    // join: reported the other way round, the handshake arrives at a socket
    // that is not open yet and is thrown away, and the client waits for ever.
    queueMicrotask(() => {
      on.open();
      // `connect` reports its own failures to the client and closes.
      void connect(url, socket).catch(() => undefined);
    });

    return {
      send(data) {
        const bytes =
          data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        // A copy, for the same reason frames are copied on the way out: the
        // sender is free to reuse its buffer as soon as `send` returns. Made
        // by constructing an array, which copies whatever kind it is given.
        const frame = wrap(new Uint8Array(bytes));
        queueMicrotask(() => socket.receive(frame));
      },
      close(code = CloseCode.CONSENTED) {
        queueMicrotask(() => socket.dropped(code));
      },
    };
  };

  running = {
    http,
    open,
    async stop() {
      running = undefined;
      await matchMaker.gracefullyShutdown().catch(() => undefined);
      world().shutdown();
    },
  };
  return running;
}

/**
 * Join a newly opened socket to the room its address names.
 *
 * The address is the one the client builds from a seat reservation:
 * `/<process>/<room>?sessionId=…`, as the WebSocket transport reads it.
 */
async function connect(address: string, socket: LoopbackSocket): Promise<void> {
  const url = new URL(address);
  const sessionId = url.searchParams.get('sessionId');
  const roomId = /\/[a-zA-Z0-9_-]+\/([a-zA-Z0-9_-]+)$/.exec(url.pathname)?.[1];

  if (!sessionId || !roomId) {
    socket.close(CloseCode.WITH_ERROR, 'no seat was named');
    throw new Error(`a socket was opened without a room or a session: ${address}`);
  }

  const client = new LoopbackClient(sessionId, socket);
  const reconnectionToken = url.searchParams.get('reconnectionToken');
  try {
    await connectClientToRoom(
      matchMaker.getLocalRoomById(roomId),
      asClient(client) as Parameters<typeof connectClientToRoom>[1],
      createAuthContext({
        headers: new Headers(),
        token: url.searchParams.get('_authToken') ?? undefined,
      }),
      {
        ...(reconnectionToken !== null ? { reconnectionToken } : {}),
        skipHandshake: url.searchParams.has('skipHandshake'),
      },
    );
  } catch (error) {
    const failure = error as { code?: number; message?: string };
    client.error(failure.code ?? CloseCode.WITH_ERROR, failure.message ?? 'could not join', () =>
      socket.close(reconnectionToken !== null ? CloseCode.FAILED_TO_RECONNECT : CloseCode.WITH_ERROR),
    );
    throw error;
  }
}

/**
 * Bytes as the room's decoders expect them.
 *
 * In Node a socket hands the room a `Buffer`, and parts of the library call
 * buffer methods on what they are given. Where a `Buffer` exists, incoming
 * bytes are given that shape without copying them again.
 */
function wrap(bytes: Uint8Array): Uint8Array {
  const NodeBuffer = (globalThis as { Buffer?: { from(b: ArrayBufferLike, o: number, l: number): Uint8Array } })
    .Buffer;
  return NodeBuffer ? NodeBuffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes;
}
