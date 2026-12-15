import { computed, watch } from "vue";
import type { Router } from "vue-router";
import { count, usageAllowed } from "@/lib/usage/usageBuffer";

/**
 * The after-paint half of usage counting (#1437 d1), loaded a minute after first
 * paint so none of it is in the boot bundle. Counting is off for a signed-out
 * visitor, a child and the admin, so for them no flusher chunk loads and no
 * listener is installed; an account that signs in later starts it then.
 */
export function startUsageSignals(router: Router): void {
  const load = () => {
    void Promise.all([import("@/lib/usage/usageFlush"), import("@/lib/usage/clickSignals")])
      .then(([flush, clicks]) => {
        flush.startUsageFlushing();
        clicks.installClickSignals((kind) => {
          const name = router.currentRoute.value.name;
          if (typeof name === "string") count(kind, name);
        });
      })
      .catch(() => {
        // Counting is optional: a chunk that will not load costs nothing else.
      });
  };
  const start = () => {
    if (typeof requestIdleCallback === "function") requestIdleCallback(load, { timeout: 5000 });
    else load();
  };
  const allowed = computed(() => usageAllowed());
  let started = false;
  let stopLater: (() => void) | undefined;
  // `immediate` runs the callback before `stop` is assigned, hence the flag.
  const stop = watch(
    allowed,
    (on) => {
      if (!on || started) return;
      started = true;
      start();
      stopLater?.();
    },
    { immediate: true },
  );
  stopLater = stop;
  if (started) stop();
}
