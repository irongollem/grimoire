<template>
  <!-- z-40: `sticky` makes the aside its own stacking context, so without a z-index a popover that floats past the
       sidebar over the page (#1031) is painted under the page's torn cards. Sticky page chrome tops out at z-30;
       modals and toasts stay above at z-50. -->
  <aside
    class="hidden sidenav:flex flex-col shrink-0 border-r border-border bg-card h-dvh sticky top-0 z-40"
    :class="folded ? 'w-16' : 'w-60'"
  >
    <SidebarRailLazy v-if="folded" />

    <template v-else>
      <div class="space-y-2 border-b border-border px-3 py-3">
        <div class="flex items-center justify-between gap-2 pl-1">
          <RouterLink to="/dashboard" class="block min-w-0">
            <BrandLogo class="w-34" />
          </RouterLink>
          <AppButton
            variant="subtle"
            size="sm"
            class="shrink-0 pointer-coarse:min-h-11"
            :icon="IconChevronsLeft"
            aria-label="Fold the sidebar"
            aria-expanded="true"
            :tooltip="`Fold the sidebar (${foldKeys})`"
            data-testid="sidebar-fold"
            @click="fold"
          >
            <KeyCap>{{ foldKeys }}</KeyCap>
          </AppButton>
        </div>
        <!-- The campaign session and everything running inside it — DM-only. -->
        <SessionRail v-if="isDm" />
      </div>

      <CampaignSwitcher />

      <SidebarEditBanner v-if="editing" />

      <!-- Look up (#1437), with the other tools the DM reaches for. -->
      <div class="flex items-center gap-1 border-b border-border px-2.5 py-2">
        <LookUpButton label-always testid="sidebar-lookup" class="min-w-0 flex-1 justify-start gap-1.5 px-2 whitespace-nowrap" />
        <!-- Ask Grimoire (DM only): mod+j opens it the way mod+k opens Look up. -->
        <AskButton v-if="canAsk" />
        <DiceRoller />
        <DmScratchpadToggle v-if="isDm" size="icon-sm" />
      </div>

      <SidebarNav />

      <div class="gold-divider mx-3" />

      <div class="relative flex items-center gap-2 px-3 py-2">
        <AccountMenu />
        <AppButton
          variant="ghost"
          size="inline"
          class="shrink-0 text-caption text-primary underline pointer-coarse:min-h-11"
          :aria-pressed="editing"
          label="Edit sidebar"
          data-testid="sidebar-edit"
          @click="editing = !editing"
        />
      </div>
    </template>
  </aside>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount } from "vue";
import AskButton from "@/components/ask/AskButton.vue";
import BrandLogo from "@/components/brand/BrandLogo.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import DiceRoller from "@/components/common/dice/DiceRoller.vue";
import AccountMenu from "@/components/layout/AccountMenu.vue";
import CampaignSwitcher from "@/components/layout/CampaignSwitcher.vue";
import { loadSidebarRail, SidebarRailLazy } from "@/components/layout/lazyRail";
import SessionRail from "@/components/layout/SessionRail.vue";
import SidebarNav from "@/components/layout/SidebarNav.vue";
import LookUpButton from "@/components/lookup/LookUpButton.vue";
import DmScratchpadToggle from "@/components/notes/DmScratchpadToggle.vue";
import { useCanAsk } from "@/composables/ask/useCanAsk";
import { useDmSidebarFold } from "@/composables/layout/useSidebarFold";
import { useDmNavPrefs } from "@/composables/nav/useDmNavPrefs";
import { formatCombo, isMacPlatform } from "@/lib/hotkeys";
import { IconChevronsLeft } from "@/lib/icons";
import { useAuthStore } from "@/stores/auth";

// Most pages open with the full sidebar, and most visits never edit it: neither is boot weight.
const SidebarEditBanner = defineAsyncComponent(() => import("@/components/layout/SidebarEditBanner.vue"));

const auth = useAuthStore();
const canAsk = useCanAsk();
const { folded, toggle } = useDmSidebarFold();
const { editing } = useDmNavPrefs();

const isDm = computed(() => auth.currentRole === "dm");
const foldKeys = formatCombo("mod+\\", isMacPlatform());

// A page that opens folded asks for the rail's chunk now, so it overlaps the rest of boot rather than starting at render.
if (folded.value) void loadSidebarRail().catch(() => undefined);

/**
 * Folding ends editing first. Editing shows the full sidebar whatever the page has saved, so on a page saved as the
 * rail, ending it is the fold already; toggling as well would save an unfold.
 */
function fold() {
  editing.value = false;
  if (!folded.value) toggle();
}
onBeforeUnmount(() => {
  editing.value = false;
});
</script>
