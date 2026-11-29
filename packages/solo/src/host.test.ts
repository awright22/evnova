/**
 * The game, played through the link with no network under it.
 *
 * This is the claim the single-player build rests on: the client's own SDK,
 * given a `fetch` and a `WebSocket` that go to the host instead of a port,
 * can sign up, be matched into a system, see the world, fly, and be answered.
 * It runs in Node against the server's own database driver, so what it proves
 * is the link and the host. That the host also runs in a browser is proved by
 * driving the built page (`pnpm play:solo`).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Room } from '@colyseus/sdk';

import type { SystemState } from '@marque/shared';

import type { Host } from './host.ts';
import { SOLO_HOST } from './protocol.ts';

// The server reads its configuration once, when its modules load, so the
// environment is set before any of them is imported.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = ':memory:';
process.env.INVITE_CODE = '';
process.env.STARTING_MARKS = '2500';

const HTTP = `http://${SOLO_HOST}`;

let host: Host;
let room: Room<unknown, SystemState>;
let deviceToken = '';

/** Wait for something the server will report, and say what was seen if it never is. */
async function until(what: string, ready: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`gave up waiting for ${what}`);
}

beforeAll(async () => {
  const { openStore } = await import('@marque/server/src/db/index.ts');
  const { SYSTEM_CLOCK, World, setWorld } = await import('@marque/server/src/world/World.ts');
  setWorld(new World(SYSTEM_CLOCK, openStore(':memory:')));

  const { startHost } = await import('./host.ts');
  host = await startHost();

  // Before the SDK is loaded: it keeps the `WebSocket` it finds at that moment.
  const { installSolo } = await import('./page.ts');
  installSolo(host);
}, 30_000);

afterAll(async () => {
  await room?.leave().catch(() => undefined);
  await host?.stop();
});

describe('the game over the single-player link', () => {
  it('answers the liveness route', async () => {
    const answer = await fetch(`${HTTP}/health`);
    expect(answer.status).toBe(200);
    expect(((await answer.json()) as { status: string }).status).toBe('ok');
  });

  it('enters a captain on the Register', async () => {
    const answer = await fetch(`${HTTP}/account/sign-up`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ callsign: 'Loopback', inviteCode: '' }),
    });
    expect(answer.status).toBe(200);
    const opened = (await answer.json()) as { deviceToken?: string; callsign?: string };
    expect(opened.callsign).toBe('Loopback');
    deviceToken = opened.deviceToken ?? '';
    expect(deviceToken).not.toBe('');
  });

  it('refuses a second captain the same callsign, with the status the route gives', async () => {
    const answer = await fetch(`${HTTP}/account/sign-up`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ callsign: 'Loopback', inviteCode: '' }),
    });
    expect(answer.status).toBe(409);
  });

  it('matches the captain into their system and sends the world', async () => {
    const { ColyseusSDK } = await import('@colyseus/sdk');
    const { SystemState: State, SERVER_MESSAGES, content } = await import('@marque/shared');

    const sdk = new ColyseusSDK(`ws://${SOLO_HOST}`);
    const systemId = content().tuning.start.system;
    room = await sdk.joinOrCreate<SystemState>('system', { deviceToken, systemId }, State);
    for (const type of SERVER_MESSAGES) room.onMessage(type, () => undefined);

    await until('the captain\'s own hull on the state', () => room.state.ships.get(room.sessionId) !== undefined);

    expect(room.state.systemId).toBe(systemId);
    expect(room.state.ships.get(room.sessionId)?.callsign).toBe('Loopback');
  }, 20_000);

  it('flies: inputs sent through the link move the hull on the server', async () => {
    const { Predict } = await import('@colyseus/sdk');
    const { ShipInput, content, deriveStats, placeAll, stepFlight } = await import('@marque/shared');

    const self = room.state.ships.get(room.sessionId)!;
    const { blueprints, modules, tuning } = content();
    const placements = blueprints.get(self.blueprint)!.placements;
    const profile = deriveStats(placeAll(placements, modules), tuning, {
      cargo: self.laden,
      propellant: self.fuel,
    }).profile;

    // The same three calls the client and the checks make to take the helm.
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

    const now = room.state.ships.get(room.sessionId)!;
    expect(Math.hypot(now.vx, now.vy)).toBeGreaterThan(0);
  }, 20_000);

  it('answers an intent with its typed refusal', async () => {
    // A lane to a system that does not exist: the request goes out, the room
    // validates it, and the refusal comes back as the reason.
    const refusal = await room.request('jump', { system: 'no-such-system' }).then(
      () => 'accepted',
      (error: unknown) => (error as { reason?: string }).reason ?? 'no reason given',
    );
    expect(refusal).not.toBe('accepted');
    expect(refusal).not.toBe('no reason given');
  });

  it('lets the captain go, and the room says so', async () => {
    const left = new Promise<number>((resolve) => room.onLeave((code) => resolve(code)));
    await room.leave();
    expect(typeof (await left)).toBe('number');
  });
});
