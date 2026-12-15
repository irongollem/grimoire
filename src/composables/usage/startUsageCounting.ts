import type { Router } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import { configureUsage, count } from "@/lib/usage/usageBuffer";

/**
 * Anonymous usage counters (#1437 d1): which screens and named actions are used
 * and where clicks rage or go dead, as weekly totals with no account on them.
 * context/features/usage-counters.md has the whole design; the limits that
 * matter here:
 *
 * - `send` is the one gate, and it fails closed. Nothing is counted for a signed
 *   out visitor, before the child link has loaded (an unknown account is not an
 *   adult one), for a child account, for the app admin (a one-person team would
 *   dominate the counts), or before the lens is known (the count would have no
 *   honest `dm`/`player` to carry).
 * - A route is its router *name* (`npc-detail`), never its path or query.
 * - Everything heavy (the flusher, the click detectors) loads after first paint.
 */

/** Register counting. Cheap and synchronous: a config closure and one router hook. */
export function startUsageCounting(router: Router): void {
  const auth = useAuthStore();
  const app = useAppUiStore();

  configureUsage(() => ({
    send:
      auth.isAuthenticated &&
      auth.childLinkLoaded &&
      !auth.isChildAccount &&
      !auth.isAppAdmin &&
      app.userMode !== "",
    lens: app.userMode === "player" ? "player" : "dm",
  }));

  router.afterEach((to, _from, failure) => {
    if (failure || typeof to.name !== "string") return;
    count("route", to.name);
  });
}

/**
 * Start flushing and click-signal detection once the page has painted. The
 * chunk holding both is a separate dynamic import, so none of it is in the boot
 * bundle and the first flush is five minutes away (or the tab hiding).
 */
export function startUsageSignalsAfterPaint(router: Router): void {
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
  if (typeof requestIdleCallback === "function") requestIdleCallback(load, { timeout: 5000 });
  else setTimeout(load, 0);
}
