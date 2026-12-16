import type { Router, RouterHistory } from "vue-router";

/**
 * The path the current history entry came from, as vue-router recorded it, or null when there is none (a fresh tab,
 * a pasted link). Read once where it is needed: a later push changes it.
 *
 * vue-router 5.7 types `router.options.history` as a Pick of `RouterHistory` without `state`, though the router still
 * holds the full `createWebHistory()` object. This is the one place that says so, rather than a cast at every reader.
 */
export function historyBack(router: Pick<Router, "options">): string | null {
  const back: unknown = (router.options?.history as RouterHistory | undefined)?.state?.back;
  return typeof back === "string" ? back : null;
}
