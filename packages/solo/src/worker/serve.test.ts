/**
 * The page and the worker, talking as they do in the browser, in Node.
 *
 * Everything the single-player build runs is here except the browser itself:
 * the client's SDK, the `fetch` and `WebSocket` stand-ins, the page's link,
 * the worker's message loop, the host, the rooms, and the world on SQLite in
 * WebAssembly. The one thing faked is the pair of `postMessage` calls between
 * page and worker. The fake does what the real one does: it delivers later,
 * and it delivers a structured clone, detaching any buffer that was handed
 * over. A frame used after it was transferred fails here as it would there.
 *
 * What only a browser can show (the bundle, a real worker, IndexedDB) is
 * checked by driving the built page: `pnpm play:solo`.
 */

import initSqlJs from 'sql.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Room } from '@colyseus/sdk';

import type { SystemState } from '@marque/shared';

import type { Host } from '../host.ts';
import { SOLO_HOST, SoloError, type FromWorker, type SocketEvents } from '../protocol.ts';
import { connectWorker, type WorkerLike, type WorkerLink } from '../workerLink.ts';

import { serve, type Backing } from './serve.ts';

// The server reads its configuration once, when its modules load, so the
// environment is set before any of them is imported.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = ':memory:';
process.env.INVITE_CODE = '';
process.env.STARTING_MARKS = '2500';

const HTTP = `http://${SOLO_HOST}`;

/** A page-side worker object wired to a message loop, with `postMessage` as it really behaves. */
function wire(backing: Backing): WorkerLike {
  let deliver: ((message: FromWorker) => void) | undefined;
  const receive = serve(backing, (message, transfer = []) => {
    const arrived = structuredClone(message, { transfer });
    setTimeout(() => deliver?.(arrived), 0);
  });
  return {
    postMessage(message, transfer) {
      const arrived = structuredClone(message, { transfer });
      setTimeout(() => receive(arrived), 0);
    },
    listen(onMessage) {
      deliver = onMessage;
    },
  };
}

/** Wait for something the server will report, and say what was being waited for if it never is. */
async function until(what: string, ready: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`gave up waiting for ${what}`);
}

describe('a world that starts', () => {
  let host: Host | undefined;
  let link: WorkerLink;
  let room: Room<unknown, SystemState>;
  let deviceToken = '';
  const kept = { saves: 0, erases: 0 };
  /** Lets the test decide when the world comes up. */
  let letItStart!: () => void;
  const mayStart = new Promise<void>((resolve) => {
    letItStart = resolve;
  });

  beforeAll(async () => {
    const backing: Backing = {
      async boot() {
        await mayStart;
        const SQL = await initSqlJs();
        const { openSqliteStore } = await import('../sqlite.ts');
        const { SYSTEM_CLOCK, World, setWorld } = await import('@marque/server/src/world/World.ts');
        setWorld(new World(SYSTEM_CLOCK, openSqliteStore(new SQL.Database())));
        const { startHost } = await import('../host.ts');
        host = await startHost();
        return { host, restored: false, keeping: 'kept' };
      },
      save: () => {
        kept.saves += 1;
        return Promise.resolve();
      },
      erase: () => {
        kept.erases += 1;
        return Promise.resolve();
      },
    };

    link = connectWorker(wire(backing));

    // Before the SDK is loaded: it keeps the `WebSocket` it finds at that moment.
    const { installSolo } = await import('../page.ts');
    installSolo(link);
  }, 30_000);

  afterAll(async () => {
    await room?.leave().catch(() => undefined);
    await host?.stop();
  });

  it('answers a request made before the world was up, once it is', async () => {
    let answered = false;
    const early = fetch(`${HTTP}/health`).then((answer) => {
      answered = true;
      return answer;
    });

    // Long enough for the request to have crossed and been answered if
    // anything were going to answer it early.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(answered).toBe(false);

    letItStart();
    await expect(link.ready).resolves.toEqual({ restored: false, keeping: 'kept' });

    const answer = await early;
    expect(answer.status).toBe(200);
    expect(((await answer.json()) as { status: string }).status).toBe('ok');
  }, 30_000);

  it('enters a captain and reports a refusal with the status the route gave', async () => {
    const signUp = (): Promise<Response> =>
      fetch(`${HTTP}/account/sign-up`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ callsign: 'Across', inviteCode: '' }),
      });

    const first = await signUp();
    expect(first.status).toBe(200);
    deviceToken = ((await first.json()) as { deviceToken?: string }).deviceToken ?? '';
    expect(deviceToken).not.toBe('');

    expect((await signUp()).status).toBe(409);
  });

  it('joins a system and is sent the world, every frame whole', async () => {
    const { ColyseusSDK } = await import('@colyseus/sdk');
    const { SystemState: State, SERVER_MESSAGES, content } = await import('@marque/shared');

    const sdk = new ColyseusSDK(`ws://${SOLO_HOST}`);
    const systemId = content().tuning.start.system;
    room = await sdk.joinOrCreate<SystemState>('system', { deviceToken, systemId }, State);
    for (const type of SERVER_MESSAGES) room.onMessage(type, () => undefined);

    await until("the captain's own hull on the state", () => room.state.ships.get(room.sessionId) !== undefined);
    expect(room.state.systemId).toBe(systemId);
    expect(room.state.ships.get(room.sessionId)?.callsign).toBe('Across');
  }, 20_000);

  it('carries inputs to the server and the moved hull back', async () => {
    const { Predict } = await import('@colyseus/sdk');
    const { ShipInput, content, deriveStats, placeAll, stepFlight } = await import('@marque/shared');

    const self = room.state.ships.get(room.sessionId)!;
    const { blueprints, modules, tuning } = content();
    const profile = deriveStats(placeAll(blueprints.get(self.blueprint)!.placements, modules), tuning, {
      cargo: self.laden,
      propellant: self.fuel,
    }).profile;

    const predict = Predict.get(room, { mode: 'lerp', delay: 100 });
    const input = room.input({ type: ShipInput });
    predict.reconciler(self, {
      input,
      fields: ['x', 'y', 'vx', 'vy', 'angle', 'angVel'],
      step: (ctx, state, cmd) => stepFlight(state, cmd, profile, ctx),
    });

    const from = { x: self.x, y: self.y };
    input.data.thrust = 1;
    const burn = setInterval(() => {
      const due = predict.tick(performance.now());
      for (let i = 0; i < due; i++) input.send();
    }, 16);
    try {
      await until('the hull to have moved', () => {
        const now = room.state.ships.get(room.sessionId);
        return now !== undefined && Math.hypot(now.x - from.x, now.y - from.y) > 5;
      });
    } finally {
      clearInterval(burn);
    }
  }, 20_000);

  it('passes a save and an erase to whatever keeps the world, and says when each is done', async () => {
    await link.save();
    expect(kept).toEqual({ saves: 1, erases: 0 });
    await link.erase();
    expect(kept).toEqual({ saves: 1, erases: 1 });
  });

  it('tells the room when the page closes its socket', async () => {
    const left = new Promise<number>((resolve) => room.onLeave((code) => resolve(code)));
    await room.leave();
    expect(typeof (await left)).toBe('number');
  });
});

describe('a world with no worker', () => {
  it('fails as a world that would not start, so the client has something to show', async () => {
    const { failedLink } = await import('../workerLink.ts');
    const link = failedLink(new SoloError('unsupported', 'this browser would not start a worker'));

    await expect(link.ready).rejects.toMatchObject({ reason: 'unsupported' });
    await expect(
      link.http({ method: 'GET', url: `${HTTP}/health`, headers: {}, body: undefined }),
    ).rejects.toBeInstanceOf(SoloError);

    const closed: number[] = [];
    link.open(`ws://${SOLO_HOST}/process/room?sessionId=s`, {
      open: () => undefined,
      message: () => undefined,
      close: (code) => closed.push(code),
    });
    await until('the socket to be closed', () => closed.length === 1);
    expect(closed).toEqual([1006]);
  });
});

describe('a world that is kept', () => {
  it('tells whoever is listening each time the worker says it has been written', () => {
    let deliver: ((message: FromWorker) => void) | undefined;
    const link = connectWorker({
      postMessage: () => undefined,
      listen(onMessage) {
        deliver = onMessage;
      },
    });

    let heard = 0;
    link.onKept(() => {
      heard += 1;
    });
    deliver?.({ kind: 'kept' });
    deliver?.({ kind: 'kept' });
    expect(heard).toBe(2);
  });
});

describe('a world that does not start', () => {
  const failing = (error: Error, erased: { count: number } = { count: 0 }): Backing => ({
    boot: () => Promise.reject(error),
    save: () => Promise.resolve(),
    erase: () => {
      erased.count += 1;
      return Promise.resolve();
    },
  });

  it('says another tab has it, when that is why', async () => {
    const link = connectWorker(wire(failing(new SoloError('open-elsewhere', 'open in another tab'))));
    await expect(link.ready).rejects.toMatchObject({ reason: 'open-elsewhere' });
  });

  it('calls any other failure broken, and keeps its message', async () => {
    const link = connectWorker(wire(failing(new Error('database is at schema version 99'))));
    await expect(link.ready).rejects.toMatchObject({
      reason: 'broken',
      message: 'database is at schema version 99',
    });
  });

  it('fails whatever was waiting on it, and whatever is asked afterwards', async () => {
    const link = connectWorker(wire(failing(new Error('no'))));
    const request = { method: 'GET', url: `${HTTP}/health`, headers: {}, body: undefined };

    const closed: number[] = [];
    const events: SocketEvents = {
      open: () => undefined,
      message: () => undefined,
      close: (code) => closed.push(code),
    };

    const waiting = link.http(request);
    link.open(`ws://${SOLO_HOST}/process/room?sessionId=s`, events);
    await expect(waiting).rejects.toBeInstanceOf(SoloError);
    expect(closed).toEqual([1006]);

    await expect(link.http(request)).rejects.toBeInstanceOf(SoloError);
    link.open(`ws://${SOLO_HOST}/process/room?sessionId=t`, events);
    await until('the late socket to be closed', () => closed.length === 2);
    expect(closed).toEqual([1006, 1006]);
  });

  it('can still be told to erase the kept world, which is the way out', async () => {
    const erased = { count: 0 };
    const link = connectWorker(wire(failing(new Error('no'), erased)));
    await expect(link.ready).rejects.toBeInstanceOf(SoloError);
    await link.erase();
    expect(erased.count).toBe(1);
  });

  it('treats a worker that dies before the world is up as a failed start', async () => {
    let raise: ((message: string | undefined) => void) | undefined;
    const link = connectWorker({
      postMessage: () => undefined,
      listen(_onMessage, onError) {
        raise = onError;
      },
    });
    const pending = link.save();
    raise?.('the script would not load');
    await expect(link.ready).rejects.toMatchObject({
      reason: 'unsupported',
      message: 'the script would not load',
    });
    // Nobody is there to answer, so nothing asked of it is left waiting.
    await expect(pending).rejects.toBeInstanceOf(SoloError);
    await expect(link.erase()).rejects.toBeInstanceOf(SoloError);
  });
});
