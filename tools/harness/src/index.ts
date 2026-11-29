/**
 * Process handling shared by the tools that start a server.
 *
 * Every one of them starts the server through `pnpm exec`, which means the
 * server is a grandchild: `child.kill()` signals the wrapper and leaves the
 * server listening. A leaked server is not a quiet failure — the next run's
 * health check finds it, decides the server is up, and then runs every
 * assertion against the wrong process with the wrong database, failing
 * somewhere far from the cause. So the tools start a process group and signal
 * the group.
 */

import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';

/**
 * Start a process in its own group.
 *
 * Takes the same options as `spawn`, with `detached` forced on: a caller that
 * turned it off would reintroduce the leak this module exists to prevent.
 */
export function spawnGroup(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
): ChildProcess {
  const child = spawn(command, args, { ...options, detached: true });
  watch(child);
  return child;
}

/**
 * Every group this process has started and not yet stopped.
 *
 * A group signalled by `stopGroup` is cleaned up by its own `finally`. This
 * set is for the other ending: the tool itself being killed. A detached group
 * does not die with its parent — that is the point of detaching it — so a
 * capture run stopped with SIGTERM, or cut short by `timeout`, leaves a game
 * server listening and the next run refuses to start. Two runs of the
 * write-off capture were lost to exactly that before the port guard existed
 * to name it, and one more after.
 */
const groups = new Set<ChildProcess>();

function watch(child: ChildProcess): void {
  groups.add(child);
  child.once('exit', () => groups.delete(child));
  reap();
}

/** Installed once, on first use, so a tool that starts nothing pays nothing. */
let reaping = false;

function reap(): void {
  if (reaping) return;
  reaping = true;

  // No awaiting here. A signal handler gets one synchronous pass before the
  // process goes, so this asks for nothing politely: every group is killed
  // outright. They are servers, previews and bots with no state worth
  // flushing, and the alternative is leaving one listening.
  const sweep = (): void => {
    for (const child of groups) signalGroup(child, 'SIGKILL');
    groups.clear();
  };

  process.on('exit', sweep);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      sweep();
      // Having handled it, this process still has to go, and with the status
      // the signal means rather than a clean zero.
      process.exit(signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 129);
    });
  }
}

/** Signal a whole process group, falling back to the child alone. */
export function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (child.pid !== undefined) {
      process.kill(-child.pid, signal);
      return;
    }
  } catch {
    // No group, or it is already gone. Fall through to the child itself.
  }
  try {
    child.kill(signal);
  } catch {
    // Nothing left to signal.
  }
}

/**
 * Stop a process and everything it started.
 *
 * Asks politely, then insists. Resolves once the process has actually gone,
 * so a caller can rely on its port being free afterwards.
 */
export async function stopGroup(
  child: ChildProcess,
  options: { graceful?: boolean; timeoutMs?: number } = {},
): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;

  signalGroup(child, options.graceful === false ? 'SIGKILL' : 'SIGTERM');
  const timer = setTimeout(
    () => signalGroup(child, 'SIGKILL'),
    options.timeoutMs ?? 8000,
  );
  try {
    await once(child, 'exit');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Refuse to run against a server this process did not start.
 *
 * Returns nothing when the port is free, and throws otherwise. Call it before
 * spawning: it turns "the assertions all failed strangely" into one sentence
 * naming the real problem.
 *
 * It binds the port rather than asking it a question. The first version
 * fetched `/health` and treated any failure as "free", which cannot tell
 * nothing-is-listening from something-is-listening-that-will-not-answer —
 * and a game server left behind by a killed capture run is exactly the
 * second. That run then failed forty-five seconds later with a stack trace
 * about matchmaking. Binding is the only question whose answer is the one
 * that matters: can this process have the port.
 */
export async function requirePortFree(port: number, what = 'a server'): Promise<void> {
  const taken = await new Promise<boolean>((decide) => {
    const probe = createServer();
    probe.once('error', () => decide(true));
    probe.once('listening', () => probe.close(() => decide(false)));
    probe.listen(port, '127.0.0.1');
  });
  if (!taken) return;
  throw new Error(
    `something is already listening on :${port}. That is probably ${what} left ` +
      `by an earlier run; stop it and try again.`,
  );
}

/**
 * The names the client keeps a captain under in the browser's storage.
 *
 * A tool that signs a page in as a seeded captain writes to them before the
 * client boots. They are the client's own, read from its source, so a tool
 * never writes to a name the client has stopped reading.
 */
export { storageKeys, type StorageKeys } from '@marque/client/src/storage.ts';

