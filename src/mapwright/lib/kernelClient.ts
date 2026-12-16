/*
 * One long-lived kernel worker, with replies matched to requests by id. Without a Worker (an old browser, a
 * test) the job runs where it is called. There is no cancel: a caller that no longer wants a reply drops it.
 */
import { answer, type KernelJob, type KernelReply, type KernelRequest, type KernelResult } from "@/mapwright/lib/jobs";

export interface KernelWorkerLike {
  onmessage: ((event: MessageEvent<KernelReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: KernelRequest): void;
  terminate(): void;
}

export interface KernelClient {
  run<J extends KernelJob>(job: J): Promise<KernelResult<J>>;
  /** Stops the worker and rejects what it still owed. A later run starts a new one. */
  dispose(): void;
  /** How many jobs still wait for a reply. */
  readonly owed: number;
}

interface Pending {
  resolve(result: KernelResult): void;
  reject(error: Error): void;
}

function browserWorker(): KernelWorkerLike {
  return new Worker(new URL("./kernelWorker.ts", import.meta.url), { type: "module" });
}

export function createKernelClient(
  makeWorker: (() => KernelWorkerLike) | null = typeof Worker === "undefined" ? null : browserWorker,
): KernelClient {
  const pending = new Map<number, Pending>();
  let worker: KernelWorkerLike | null = null;
  let lastId = 0;

  function settle(reply: KernelReply) {
    const owed = pending.get(reply.id);
    if (!owed) return;
    pending.delete(reply.id);
    if (reply.ok) owed.resolve(reply.result);
    else owed.reject(new Error(reply.message));
  }

  /** A worker that failed is not asked again: the next run starts a fresh one. */
  function stop(reason: string) {
    worker?.terminate();
    worker = null;
    for (const owed of pending.values()) owed.reject(new Error(reason));
    pending.clear();
  }

  function start(make: () => KernelWorkerLike): KernelWorkerLike {
    const made = make();
    made.onmessage = (event) => settle(event.data);
    made.onerror = (event) => stop(event.message || "The map worker failed.");
    return made;
  }

  return {
    run<J extends KernelJob>(job: J): Promise<KernelResult<J>> {
      const id = ++lastId;
      return new Promise<KernelResult>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        if (!makeWorker) {
          settle(answer({ id, job }).reply);
          return;
        }
        try {
          worker ??= start(makeWorker);
          worker.postMessage({ id, job });
        } catch (error) {
          // A job that cannot be cloned (a reactive proxy, say) was never sent, so no reply will clear it.
          pending.delete(id);
          reject(error as Error);
        }
      }) as Promise<KernelResult<J>>;
    },
    dispose: () => stop("The map worker was stopped."),
    get owed() {
      return pending.size;
    },
  };
}
