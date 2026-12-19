/*
 * The page's end of the renderer (#1456): one long-lived worker, replies matched to requests by id, and the same
 * jobs run on the page where the browser cannot draw in a worker. A later bitmap supersedes every earlier
 * bitmap, running or waiting: those promises reject with `InkSupersededError` and never resolve, so no caller checks.
 */
import type {
  AnyRenderResult,
  InkPhase,
  InkReply,
  InkRequest,
  LandRenderJob,
  LandRenderResult,
  RenderJob,
  RenderResult,
  TownRenderJob,
} from "@/mapwright/lib/ink/inkJobs";
import type { GrowthWatcher } from "@/mapwright/lib/town/growth";

export class InkSupersededError extends Error {
  override name = "InkSupersededError";
}

export interface InkWorkerLike {
  onmessage: ((event: MessageEvent<InkReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: InkRequest): void;
  terminate(): void;
}

export interface InkClient {
  /** `onGrowth` hears how the town grows before the picture answers, when it has to be generated. */
  render(job: Omit<TownRenderJob, "kind">, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<RenderResult>;
  /** A land: the same phases, supersede rule and worker, answered with the result of a land. */
  renderLand(job: Omit<LandRenderJob, "kind">, onPhase?: (phase: InkPhase) => void): Promise<LandRenderResult>;
  /** Stops the worker and rejects what it still owed. A later render starts a new one. */
  dispose(): void;
}

/** Takes requests and answers each through `post`. */
export type InkPort = ((request: InkRequest) => void) & { dispose?(): void };

interface Pending {
  job: RenderJob;
  onPhase?: (phase: InkPhase) => void;
  onGrowth?: GrowthWatcher;
  resolve(result: AnyRenderResult): void;
  reject(error: Error): void;
}

function browserWorker(): InkWorkerLike {
  return new Worker(new URL("./inkWorker.ts", import.meta.url), { type: "module" });
}

/** Loaded only where needed, so the generator stays out of the page's own bundle. */
async function pagePort(post: (reply: InkReply) => void): Promise<InkPort> {
  const { browserEnv, createInkQueue, createInkRunner } = await import("@/mapwright/lib/ink/inkJobs");
  const makeCanvas = (width: number, height: number) => Object.assign(document.createElement("canvas"), { width, height });
  return createInkQueue(createInkRunner(browserEnv(makeCanvas)), post);
}

export function createInkClient(
  makeWorker: (() => InkWorkerLike) | null = typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined"
    ? null
    : browserWorker,
  makePagePort: (post: (reply: InkReply) => void) => Promise<InkPort> = pagePort,
): InkClient {
  const pending = new Map<number, Pending>();
  let worker: InkWorkerLike | null = null;
  let useWorker = makeWorker !== null;
  let page: Promise<InkPort> | null = null;
  let lastId = 0;

  function settle(reply: InkReply) {
    const owed = pending.get(reply.id);
    if (!owed) {
      // Nobody waits for it, and a bitmap holds memory until closed.
      if ("ok" in reply && reply.ok) reply.result.bitmap?.close();
      return;
    }
    if ("phase" in reply) {
      owed.onPhase?.(reply.phase);
    } else if ("snapshot" in reply) {
      owed.onGrowth?.(reply.snapshot);
    } else if (!reply.ok && reply.unsupported) {
      fallBack();
    } else {
      pending.delete(reply.id);
      if (reply.ok) owed.resolve(reply.result);
      else owed.reject(reply.superseded ? new InkSupersededError(reply.message) : new Error(reply.message));
    }
  }

  /** A worker that failed is not asked again: the next render starts a fresh one. */
  function stop(reason: string) {
    worker?.terminate();
    worker = null;
    for (const owed of pending.values()) owed.reject(new Error(reason));
    pending.clear();
  }

  /** Stops the page's own drawing: what it queued, what it kept, and the port still being loaded. */
  function stopPage() {
    void page?.then(
      (port) => port.dispose?.(),
      () => {},
    );
    page = null;
  }

  function sendToPage(id: number, job: RenderJob) {
    page ??= makePagePort(settle);
    page.then(
      (port) => {
        // Rejected or superseded while the generator loaded: it must not draw.
        if (pending.has(id)) port({ id, job });
      },
      (error: unknown) => {
        page = null;
        pending.get(id)?.reject(error instanceof Error ? error : new Error(String(error)));
        pending.delete(id);
      },
    );
  }

  function fallBack() {
    if (!useWorker) return;
    useWorker = false;
    worker?.terminate();
    worker = null;
    for (const [id, owed] of pending) sendToPage(id, owed.job);
  }

  function send(id: number, job: RenderJob) {
    if (!useWorker || !makeWorker) {
      sendToPage(id, job);
      return;
    }
    if (!worker) {
      worker = makeWorker();
      worker.onmessage = (event) => settle(event.data);
      worker.onerror = (event) => stop(event.message || "The map worker failed.");
    }
    worker.postMessage({ id, job });
  }

  function submit(full: RenderJob, onPhase?: (phase: InkPhase) => void, onGrowth?: GrowthWatcher): Promise<AnyRenderResult> {
    const id = ++lastId;
    // A bitmap is for the screen: a newer one replaces every older one, started or not, a town's or a land's.
    if (full.output === "bitmap") {
      for (const [olderId, older] of pending) {
        if (older.job.output !== "bitmap") continue;
        pending.delete(olderId);
        older.reject(new InkSupersededError("A later drawing replaced this one."));
      }
    }
    return new Promise<AnyRenderResult>((resolve, reject) => {
      pending.set(id, { job: full, onPhase, onGrowth, resolve, reject });
      try {
        send(id, full);
      } catch (error) {
        // A job that cannot be cloned was never sent, so no reply will clear it.
        pending.delete(id);
        reject(error as Error);
      }
    });
  }

  return {
    // The runner answers a job with the result of its own kind, so each method hands back what it asked for.
    render: (job, onPhase, onGrowth) => submit({ ...job, watch: !!onGrowth, kind: "render" }, onPhase, onGrowth) as Promise<RenderResult>,
    renderLand: (job, onPhase) => submit({ ...job, kind: "render-land" }, onPhase) as Promise<LandRenderResult>,
    dispose() {
      stop("The map worker was stopped.");
      stopPage();
    },
  };
}
