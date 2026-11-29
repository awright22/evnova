/**
 * The worker's side of the conversation with the page.
 *
 * Takes the messages the page sends (`ToWorker`) and answers them
 * (`FromWorker`): starts the world when told to, then passes HTTP requests and
 * socket traffic to the host and sends back what the host says.
 *
 * It knows nothing about workers. What starts the world, saves it and erases
 * it is handed in (`Backing`), and so is the function that posts a message.
 * The worker gives it the real ones (`main.ts`). The tests give it a world in
 * memory and a pair of queues, and run the page's code against it in Node.
 */

import {
  SoloError,
  type FromWorker,
  type Keeping,
  type SocketHandle,
  type SoloLink,
  type SoloOptions,
  type ToWorker,
} from '../protocol.ts';

/** What the loop needs done for it. */
export interface Backing {
  /** Open the world and start the host on it. */
  boot(options: SoloOptions): Promise<{
    readonly host: SoloLink;
    readonly restored: boolean;
    readonly keeping: Keeping;
  }>;
  /** Keep the world as it is now. */
  save(): Promise<void>;
  /** Throw the kept world away. The running one is left as it is. */
  erase(): Promise<void>;
}

export type Post = (message: FromWorker, transfer?: Transferable[]) => void;

/** A message that is passed on to the host. */
type ForHost = Extract<ToWorker, { kind: 'http' | 'open' | 'data' | 'close' }>;

function textOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Start answering. Returns the function to hand each of the page's messages to. */
export function serve(backing: Backing, post: Post): (message: ToWorker) => void {
  let phase: 'idle' | 'starting' | 'ready' | 'failed' = 'idle';
  let host: SoloLink | undefined;
  /** What the page sent while the world was still starting, in order. */
  const early: ForHost[] = [];
  const sockets = new Map<number, SocketHandle>();

  const pass = (link: SoloLink, message: ForHost): void => {
    switch (message.kind) {
      case 'http': {
        const { id } = message;
        link.http(message.request).then(
          (response) => post({ kind: 'http', id, response }),
          // The host answers refusals itself, with a status. Reaching here
          // means it threw, which is a fault and is reported as one.
          (error: unknown) =>
            post({
              kind: 'http',
              id,
              response: {
                status: 500,
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ error: 'host-fault', message: textOf(error) }),
              },
            }),
        );
        return;
      }
      case 'open': {
        const { socket } = message;
        if (sockets.has(socket)) return;
        sockets.set(
          socket,
          link.open(message.url, {
            open: () => post({ kind: 'opened', socket }),
            // The frame is handed over, not copied: the host made it for this.
            message: (data) => post({ kind: 'data', socket, data }, [data]),
            close: (code, reason) => {
              sockets.delete(socket);
              post({ kind: 'closed', socket, code, reason });
            },
          }),
        );
        return;
      }
      case 'data':
        sockets.get(message.socket)?.send(message.data);
        return;
      case 'close':
        sockets.get(message.socket)?.close(message.code, message.reason);
        sockets.delete(message.socket);
        return;
    }
  };

  const finish = (id: number, work: Promise<void>): void => {
    work.then(
      () => post({ kind: 'done', id }),
      (error: unknown) => post({ kind: 'done', id, error: textOf(error) }),
    );
  };

  return (message) => {
    switch (message.kind) {
      case 'boot':
        if (phase !== 'idle') return;
        phase = 'starting';
        backing.boot(message.options).then(
          (started) => {
            host = started.host;
            phase = 'ready';
            post({ kind: 'ready', restored: started.restored, keeping: started.keeping });
            for (const waiting of early.splice(0)) pass(host, waiting);
          },
          (error: unknown) => {
            phase = 'failed';
            early.length = 0;
            post({
              kind: 'failed',
              reason: error instanceof SoloError ? error.reason : 'broken',
              message: textOf(error),
            });
          },
        );
        return;

      // These two are answered whatever state the world is in. Erasing a saved
      // world that will not start is the way out of that state.
      case 'save':
        finish(message.id, backing.save());
        return;
      case 'erase':
        finish(message.id, backing.erase());
        return;

      default:
        // After a failure the page has been told, and answers its own callers.
        if (phase === 'failed') return;
        if (host) pass(host, message);
        else early.push(message);
    }
  };
}
