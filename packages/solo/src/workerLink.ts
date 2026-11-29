/**
 * The page's side of the conversation with the worker.
 *
 * A `SoloLink` whose far end is the game server in a Web Worker. HTTP requests
 * and socket traffic are numbered, posted across, and matched to their answers
 * when those come back. `page.ts` puts this link behind `fetch` and
 * `WebSocket`; neither it nor the client knows a worker is involved.
 *
 * The worker is handed in and not made here, so that the tests can pass
 * something that only behaves like one.
 */

import {
  SoloError,
  type FromWorker,
  type Keeping,
  type LinkResponse,
  type SocketEvents,
  type SoloLink,
  type SoloOptions,
  type ToWorker,
} from './protocol.ts';

/** A worker, reduced to what this uses of one. */
export interface WorkerLike {
  postMessage(message: ToWorker, transfer: Transferable[]): void;
  /**
   * Say where to deliver what the worker posts, and any error it raises with
   * nothing to catch it. Called once.
   */
  listen(onMessage: (message: FromWorker) => void, onError: (message: string | undefined) => void): void;
}

/** A real `Worker`, as a `WorkerLike`. */
export function fromWorker(worker: Worker): WorkerLike {
  return {
    postMessage: (message, transfer) => worker.postMessage(message, transfer),
    listen(onMessage, onError) {
      worker.onmessage = (event: MessageEvent<FromWorker>) => onMessage(event.data);
      worker.onerror = (event) => onError(event.message);
    },
  };
}

/** What the worker says once the world is up. */
export interface Started {
  readonly restored: boolean;
  readonly keeping: Keeping;
}

export interface WorkerLink extends SoloLink {
  /**
   * Settles once the world has started or failed to.
   *
   * Resolves with whether a saved world was found, and whether this one is
   * being kept. Rejects with a `SoloError` that says why. Nothing has to wait
   * for it: requests made before the world is up are held by the worker and
   * answered when it is.
   */
  readonly ready: Promise<Started>;
  /** Keep the world as it is now. Resolves when it has been written. */
  save(): Promise<void>;
  /**
   * Be told each time the world has been written to storage, whether it was
   * asked for here or done by the worker on its own schedule.
   */
  onKept(listener: () => void): void;
  /** Throw the kept world away. The page should be reloaded afterwards. */
  erase(): Promise<void>;
}

/** WebSocket's code for a connection that ended without a close frame. */
const ABNORMAL_CLOSURE = 1006;

interface Waiting<T> {
  resolve(value: T): void;
  reject(error: Error): void;
}

/** Tell the worker to start the world, and return the link to it. */
export function connectWorker(worker: WorkerLike, options: SoloOptions = {}): WorkerLink {
  let failure: SoloError | undefined;
  /** Set when the worker itself never ran, as distinct from running and reporting a failed start. */
  let noWorker: SoloError | undefined;
  let started = false;
  let lastId = 0;
  const requests = new Map<number, Waiting<LinkResponse>>();
  const jobs = new Map<number, Waiting<void>>();
  const sockets = new Map<number, SocketEvents>();
  const keptListeners: (() => void)[] = [];

  let ready!: Waiting<Started>;
  const readyPromise = new Promise<Started>((resolve, reject) => {
    ready = { resolve, reject };
  });
  // A caller that never looks at `ready` must not turn a failed start into an
  // unhandled rejection. One that does look still gets the rejection.
  readyPromise.catch(() => undefined);

  const fail = (error: SoloError): void => {
    if (failure) return;
    failure = error;
    ready.reject(error);
    for (const request of requests.values()) request.reject(error);
    requests.clear();
    for (const on of sockets.values()) on.close(ABNORMAL_CLOSURE, error.message);
    sockets.clear();
  };

  const receive = (data: FromWorker): void => {
    switch (data.kind) {
      case 'ready':
        started = true;
        ready.resolve({ restored: data.restored, keeping: data.keeping });
        return;
      case 'failed':
        fail(new SoloError(data.reason, data.message));
        return;
      case 'http':
        requests.get(data.id)?.resolve(data.response);
        requests.delete(data.id);
        return;
      case 'opened':
        sockets.get(data.socket)?.open();
        return;
      case 'data':
        sockets.get(data.socket)?.message(data.data);
        return;
      case 'closed':
        sockets.get(data.socket)?.close(data.code, data.reason);
        sockets.delete(data.socket);
        return;
      case 'done': {
        const job = jobs.get(data.id);
        jobs.delete(data.id);
        if (data.error === undefined) job?.resolve();
        else job?.reject(new Error(data.error));
        return;
      }
      case 'kept':
        for (const listener of keptListeners) listener();
        return;
    }
  };

  worker.listen(receive, (message) => {
    // Before the world is up, an error in the worker means it will never be:
    // its script did not load, or was not allowed to run. That is the page's
    // surroundings refusing it and not a world gone wrong, so it is reported
    // as unsupported, which offers no remedy that would throw a world away.
    // Afterwards it is one fault in a running server, which the browser has
    // already logged, and the session goes on.
    if (!started) {
      const gone = new SoloError('unsupported', message ?? 'the worker stopped before the world was up');
      fail(gone);
      // A worker that reported a failed start is still there to be told to
      // erase the kept world. One that never ran is not, and anything asked
      // of it would wait for ever, so those are refused here.
      noWorker = gone;
      for (const waiting of jobs.values()) waiting.reject(gone);
      jobs.clear();
    }
  });

  const job = (kind: 'save' | 'erase'): Promise<void> => {
    if (noWorker) return Promise.reject(noWorker);
    return new Promise<void>((resolve, reject) => {
      lastId += 1;
      jobs.set(lastId, { resolve, reject });
      worker.postMessage({ kind, id: lastId }, []);
    });
  };

  worker.postMessage({ kind: 'boot', options }, []);

  return {
    ready: readyPromise,

    http(request) {
      if (failure) return Promise.reject(failure);
      return new Promise<LinkResponse>((resolve, reject) => {
        lastId += 1;
        requests.set(lastId, { resolve, reject });
        worker.postMessage({ kind: 'http', id: lastId, request }, []);
      });
    },

    open(url, on) {
      lastId += 1;
      const socket = lastId;

      if (failure) {
        const { message } = failure;
        queueMicrotask(() => on.close(ABNORMAL_CLOSURE, message));
        return { send: () => undefined, close: () => undefined };
      }

      sockets.set(socket, on);
      worker.postMessage({ kind: 'open', socket, url }, []);

      return {
        send(data) {
          // A copy in a buffer of its own, which is then handed over and not
          // copied a second time. The caller keeps and reuses the original.
          const view =
            data instanceof ArrayBuffer
              ? new Uint8Array(data)
              : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          const frame = new Uint8Array(view).buffer;
          worker.postMessage({ kind: 'data', socket, data: frame }, [frame]);
        },
        close(code = 1000, reason = '') {
          // The caller reports its own close. Anything the worker still sends
          // for this socket has nowhere to go, and is dropped.
          if (sockets.delete(socket)) worker.postMessage({ kind: 'close', socket, code, reason }, []);
        },
      };
    },

    save: () => job('save'),
    erase: () => job('erase'),
    onKept: (listener) => {
      keptListeners.push(listener);
    },
  };
}

/**
 * A link to a world that never started, for when there is no worker to talk to.
 *
 * A browser can refuse to start the worker at all. The page still needs a
 * link, so that the client loads, asks, is refused, and shows the failure it
 * has a screen for. Without one the page would be blank.
 */
export function failedLink(error: SoloError): WorkerLink {
  const ready = Promise.reject<Started>(error);
  ready.catch(() => undefined);
  return {
    ready,
    http: () => Promise.reject(error),
    open(_url, on) {
      queueMicrotask(() => on.close(ABNORMAL_CLOSURE, error.message));
      return { send: () => undefined, close: () => undefined };
    },
    save: () => Promise.resolve(),
    erase: () => Promise.resolve(),
    onKept: () => undefined,
  };
}
