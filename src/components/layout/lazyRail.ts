// The 64px rail, loaded on demand: only the pages that open folded draw it. Apart from lazyChunks because the rail
// imports AccountMenu, which imports that. The fallbacks are render functions, not SFCs, for the same entry-size reason.
import { defineAsyncComponent, h } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import { once } from "@/components/layout/lazyChunks";
import { useDmSidebarFold } from "@/composables/layout/useSidebarFold";
import { IconChevronsRight } from "@/lib/icons";

export const loadSidebarRail = once(() => import("@/components/layout/SidebarRail.vue"));

/** A column of glyph-sized blocks, so the 64px strip is never empty. */
const Loading = () =>
  h("div", { class: "flex min-h-0 flex-1 flex-col items-center gap-3 py-3", "data-testid": "rail-skeleton", "aria-busy": "true" }, [
    h(SkeletonBlock, { class: "size-9 rounded-full" }),
    h(SkeletonBlock, { class: "h-56 w-7" }),
  ]);

/** The full sidebar is the way out: it needs no chunk of its own. */
const Failed = {
  setup() {
    const { toggle } = useDmSidebarFold();
    return () =>
      h("div", { class: "flex min-h-0 flex-1 flex-col items-center py-3", "data-testid": "rail-error", role: "alert" }, [
        h(AppButton, {
          variant: "subtle",
          size: "icon-sm",
          class: "pointer-coarse:size-11",
          icon: IconChevronsRight,
          iconSize: "md",
          "aria-label": "Open the sidebar",
          onClick: toggle,
        }),
      ]);
  },
};

export const SidebarRailLazy = defineAsyncComponent({ loader: loadSidebarRail, loadingComponent: Loading, errorComponent: Failed, delay: 0 });
