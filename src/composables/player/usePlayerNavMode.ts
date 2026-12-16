import { computed } from "vue";
import { useAbove, useIsBarNav } from "@/composables/useBreakpoint";

export type PlayerNavMode = "sidebar" | "rail" | "bar";

/**
 * Which nav the player portal wears (#1437 y5): the sidebar wherever the app's sidebar serves (`BAR_NAV_QUERY`, #575), else a
 * touch rail on a screen 64rem and wider (a landscape tablet), else the bottom bar (phones, portrait tablets). It follows the
 * queries live, so a trackpad attached to an iPad swaps the rail for the sidebar.
 */
export function usePlayerNavMode() {
  const barNav = useIsBarNav();
  const wide = useAbove("lg");
  return computed<PlayerNavMode>(() => {
    if (!barNav.value) return "sidebar";
    return wide.value ? "rail" : "bar";
  });
}
