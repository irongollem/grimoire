import { watch } from "vue";
import type { Router } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import { configureUsage, count, discardUsage } from "@/lib/usage/usageBuffer";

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

  // Counts belong to the account that made them: signing out, or in as someone
  // else, leaves nothing behind to be sent under the next session.
  watch(() => auth.user?.id, discardUsage);

  router.afterEach((to, _from, failure) => {
    if (failure || typeof to.name !== "string") return;
    count("route", to.name);
  });
}

/**
 * A visit shorter than this is counted in memory and never sent. The flusher
 * and the click detectors are two lazy chunks plus, on a tab hiding, an API
 * request, and none of that belongs in the first seconds of a visit: the
 * performance budgets (`player-cold` code requests, `resume` API requests) are
 * measured there, and a bounce is not the audience of this measurement.
 */
export const USAGE_SIGNALS_DELAY_MS = 60_000;

/**
 * Start flushing and click-signal detection a minute after first paint. Only the
 * timer is in the boot bundle: the gate, the flusher and the click detectors all
 * load from `usageSignals.ts` when it fires.
 */
export function startUsageSignalsAfterPaint(router: Router): void {
  setTimeout(() => {
    void import("./usageSignals").then((m) => m.startUsageSignals(router)).catch(() => {
      // Counting is optional: a chunk that will not load costs nothing else.
    });
  }, USAGE_SIGNALS_DELAY_MS);
}
