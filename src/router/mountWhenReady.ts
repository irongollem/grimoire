import { watch } from "vue";
import type { Router } from "vue-router";
import { lensReadFailed } from "./lens";

/**
 * Mounts the app once the router's first navigation (and its async auth guard) has landed, so the
 * right view renders at once, with no signed-out flash on a cold load of an authed route.
 *
 * The one mount that does not wait: a first navigation the guard is holding on a lens read that is
 * failing (#1448). Only App.vue's loading screen offers a way out of that, and until the app mounts
 * there is nothing on screen but index.html's splash, whose Reload boots into the same state.
 *
 * isReady() rejects when the first navigation is aborted, and the deploy reload is the one guard
 * that aborts: it has already sent the browser to the destination on the new build, so there is
 * nothing to mount and nothing to report (see installNavigationReload). Any other rejection is a
 * boot failure and is rethrown, so it still reaches Sentry as an unhandled rejection.
 */
export function mountWhenReady(router: Router, mount: () => void, leavingForNewBuild: () => boolean): Promise<void> {
  let mounted = false;
  const mountOnce = () => {
    if (mounted) return;
    mounted = true;
    mount();
  };
  watch(lensReadFailed, (failed) => {
    if (failed) mountOnce();
  });
  return router.isReady().then(mountOnce, (failure: unknown) => {
    if (leavingForNewBuild()) return;
    throw failure;
  });
}
