/**
 * What the server expects of Node's global scope, for a worker.
 *
 * Imported first by the worker, before any of the server's modules, because
 * some of them use these while they load.
 *
 * `Buffer`: the Colyseus core builds every frame it sends in one, and the
 * accounts module reads random bytes out of one as hex.
 *
 * `process`: nothing here has an environment or signals. The object is here
 * so that code which registers for a signal, or checks for `process` before
 * using it, finds something and not a reference error. Settings reach the
 * server another way (`globalThis.MARQUE_SETTINGS`, see the server's
 * `config.ts`), and the build replaces every `process.env` it finds in the
 * code with an empty object. It carries no `versions.node`, which is what
 * libraries look at to decide they are running in Node.
 *
 * `setImmediate`: the system room puts a berth's paperwork after the step
 * that asked for it, in a later turn of the event loop.
 *
 * Timer handles: in Node a timer is an object, and the Colyseus matchmaker
 * calls `unref()` on one so that it will not keep the process alive. In a
 * browser a timer is a number and there is no process to keep alive.
 */

import { Buffer } from 'buffer';

interface NodeScope {
  Buffer?: typeof Buffer;
  process?: object;
  setImmediate?: (job: (...args: unknown[]) => void, ...args: unknown[]) => number;
  clearImmediate?: (id: number) => void;
}

const scope = globalThis as unknown as NodeScope;

scope.Buffer ??= Buffer;

if (scope.process === undefined) {
  const ignore = (): void => undefined;
  const process = {
    env: {},
    argv: [],
    versions: {},
    platform: 'browser',
    on: () => process,
    once: () => process,
    off: () => process,
    removeListener: () => process,
    emit: () => false,
    cwd: () => '/',
    exit: ignore,
    nextTick: (job: (...args: unknown[]) => void, ...args: unknown[]) =>
      queueMicrotask(() => job(...args)),
  };
  scope.process = process;
}

if (scope.setImmediate === undefined) {
  // A message to oneself is delivered in a later turn, with no minimum delay.
  // A zero-length timer would do the same until timers nest, at which point
  // browsers hold each one back four milliseconds.
  const channel = new MessageChannel();
  const waiting = new Map<number, () => void>();
  let lastId = 0;

  channel.port1.onmessage = (event: MessageEvent<number>) => {
    const job = waiting.get(event.data);
    waiting.delete(event.data);
    job?.();
  };

  scope.setImmediate = (job, ...args) => {
    lastId += 1;
    waiting.set(lastId, () => job(...args));
    channel.port2.postMessage(lastId);
    return lastId;
  };
  scope.clearImmediate = (id) => {
    waiting.delete(id);
  };
}

// `unref`, `ref` and `hasRef` on a number, doing what they would mean here:
// nothing, since nothing a timer does can hold a worker open or let it go.
// On the prototype because a browser's timer handle is a bare number, and the
// alternative is to wrap every timer the worker makes, the library's own
// included, in an object for the sake of one call. `refresh` is left out on
// purpose: re-arming a timer cannot be done from its number, and a caller
// that needs it should fail where it can be seen.
for (const [name, value] of [
  ['unref', function (this: number): number { return this; }],
  ['ref', function (this: number): number { return this; }],
  ['hasRef', (): boolean => true],
] as const) {
  if (!(name in Number.prototype)) {
    Object.defineProperty(Number.prototype, name, { value, configurable: true, writable: true });
  }
}
