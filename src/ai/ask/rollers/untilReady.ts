import { watch } from "vue";

/**
 * Resolves true once `ready()` holds, false when `failed()` holds first or `timeoutMs` passes. A roll asked before its
 * tables are read waits for them here instead of reporting the book missing, which it is not.
 */
export function untilReady(ready: () => boolean, failed: () => boolean = () => false, timeoutMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    let stop: (() => void) | null = null;
    let settled = false;
    const timer = setTimeout(() => finish(false), timeoutMs);
    function finish(ok: boolean) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop?.();
      resolve(ok);
    }
    stop = watch(
      () => (ready() ? "ready" : failed() ? "failed" : "waiting"),
      (state) => {
        if (state === "ready") finish(true);
        else if (state === "failed") finish(false);
      },
      { immediate: true, flush: "sync" },
    );
    // `finish` may have run inside the immediate callback, before `stop` was assigned.
    if (settled) stop();
  });
}
