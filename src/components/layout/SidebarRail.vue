<!--
  The sidebar folded to a 64px rail of glyphs (#1437 n1). Everything the full sidebar has is here, some of it one click
  away. It is opened only by its button or mod+\, never by hovering.
-->
<template>
  <div class="flex min-h-0 flex-1 flex-col items-center">
    <div class="flex w-full shrink-0 flex-col items-center gap-1 border-b border-border py-2">
      <RailTip>
        <AppButton
          variant="subtle"
          size="icon-sm"
          class="pointer-coarse:size-11"
          :icon="IconChevronsRight"
          icon-size="md"
          aria-label="Open the sidebar"
          aria-expanded="false"
          data-testid="sidebar-unfold"
          @click="toggle"
        />
        <template #tip>
          <span>Open the sidebar</span>
          <KeyCap>{{ foldKeys }}</KeyCap>
        </template>
      </RailTip>
      <RailCampaign />
      <RailSession v-if="isDm" />
      <!-- Two to a row, so the zones above the pages stay short on a 720px screen. -->
      <div class="flex w-full flex-wrap items-center justify-center gap-x-0.5 gap-y-0.5 px-0.5 not-pointer-coarse:*:size-7 not-pointer-coarse:[&_button]:size-7">
        <AppButton
          v-if="canLookUp"
          variant="subtle"
          size="icon-sm"
          :icon="IconSearch"
          aria-label="Look up"
          :tooltip="`Look up (${lookUpKeys})`"
          data-testid="rail-lookup"
          @click="lookup.openPanel()"
        />
        <AskButton v-if="canOpenFamiliar" />
        <DiceRoller />
        <DmScratchpadToggle v-if="isDm" size="icon-sm" />
      </div>
    </div>

    <RailNav />

    <div class="gold-divider w-10" />
    <div class="shrink-0 py-2">
      <AccountMenu rail @edit-sidebar="editSidebar" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AskButton from "@/components/ask/AskButton.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import DiceRoller from "@/components/common/dice/DiceRoller.vue";
import AccountMenu from "@/components/layout/AccountMenu.vue";
import RailCampaign from "@/components/layout/RailCampaign.vue";
import RailNav from "@/components/layout/RailNav.vue";
import RailSession from "@/components/layout/RailSession.vue";
import RailTip from "@/components/layout/RailTip.vue";
import DmScratchpadToggle from "@/components/notes/DmScratchpadToggle.vue";
import { useCanOpenFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useCanLookUp } from "@/composables/layout/useCanLookUp";
import { useDmSidebarFold } from "@/composables/layout/useSidebarFold";
import { useDmNavPrefs } from "@/composables/nav/useDmNavPrefs";
import { formatCombo, isMacPlatform } from "@/lib/hotkeys";
import { IconChevronsRight, IconSearch } from "@/lib/icons";
import { useAuthStore } from "@/stores/auth";
import { useLookupUiStore } from "@/stores/ui/lookup";

const auth = useAuthStore();
// The Familiar opens for every DM, AI or not (#1449).
const canOpenFamiliar = useCanOpenFamiliar();
const canLookUp = useCanLookUp();
const lookup = useLookupUiStore();
const { toggle } = useDmSidebarFold();
const { editing } = useDmNavPrefs();

const isDm = computed(() => auth.currentRole === "dm");
const foldKeys = formatCombo("mod+\\", isMacPlatform());
const lookUpKeys = formatCombo("mod+k", isMacPlatform());

/** The rail has nothing to drag, so editing shows the full sidebar: it saves no unfold, so Done returns to the rail. */
function editSidebar() {
  editing.value = true;
}
</script>
