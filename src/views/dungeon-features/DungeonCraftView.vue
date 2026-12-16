<template>
  <PageHeader title="Dungeon Craft" description="Traps, puzzles and dungeon features">
    <template #title-suffix>
      <ManualHelpLink :page="manualPage" />
    </template>

    <template #actions>
      <!-- Library books (#1060): opt-in per campaign, as the Bestiary's are. The
           popover opens as a sheet on a phone; the header has no overflow menu. -->
      <SourcesPickerPanel
        title="Dungeon Craft Sources"
        cue-key="dungeon-craft"
        description="Enabled sources add their traps, features and puzzles to Dungeon Craft. The same books also carry roll tables, which appear on the Roll Tables page. Nothing to download."
        empty-message="No sources available yet. Ask your admin to seed the Dungeon Craft library."
        :available-sources="availableSourceData"
        :is-loading="sourcesLoading"
      >
        <template #trigger="{ open: pickerOpen, toggle }">
          <AppButton
            variant="subtle"
            size="icon-sm"
            :active="pickerOpen"
            :icon="IconLibrary"
            class="shrink-0"
            tooltip="Manage Dungeon Craft sources for this campaign"
            @click="toggle"
          />
        </template>
      </SourcesPickerPanel>

      <!-- Each tab's "New …" is hidden wherever the bottom bar shows: there its
           "+" creates in the tab that is showing (DmBottomNav), and a second
           create button in the header would only crowd the row. -->

      <!-- Features tab actions -->
      <template v-if="activeTab === 'features'">
        <ListActionButton
          v-if="rulesAiAvailable"
          :icon="IconGenerate"
          label="Generate"
          @click="openGenerator('dungeon_feature')"
        />
        <ListCreateButton
          label="New Feature"
          mobile-label="Feature"
          @click="router.push('/dungeon-features/new')"
        />
      </template>

      <!-- Traps tab actions -->
      <template v-else-if="activeTab === 'traps'">
        <ListActionButton
          v-if="rulesAiAvailable"
          :icon="IconGenerate"
          label="Generate"
          @click="openGenerator('trap')"
        />
        <ListCreateButton
          label="New Trap"
          mobile-label="Trap"
          @click="router.push('/traps/new')"
        />
      </template>

      <!-- Puzzles tab actions -->
      <template v-else>
        <ListActionButton
          v-if="isAiEnabled"
          :icon="IconGenerate"
          label="Generate"
          @click="openGenerator('puzzle')"
        />
        <ListCreateButton
          label="New Puzzle"
          mobile-label="Puzzle"
          @click="router.push('/puzzles/new')"
        />
      </template>

      <ListLayoutToggle v-model="activeLayout" />
    </template>

    <!-- Tab bar -->
    <TabBar :model-value="activeTab" :tabs="TABS" wrapper-class="mb-5 overflow-x-auto" @update:model-value="setActiveTab" />

    <!-- Tab content -->
    <DungeonCraftFeaturesTab v-if="activeTab === 'features'" />
    <DungeonCraftTrapsTab v-else-if="activeTab === 'traps'" />
    <DungeonCraftPuzzlesTab v-else />
  </PageHeader>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { IconGenerate, IconLibrary } from '@/lib/icons';


import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useCampaignStore } from "@/stores/campaign";
import PageHeader from "@/components/common/list/PageHeader.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import { useListLayout, type ListLayout } from "@/composables/useListLayout";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SourcesPickerPanel from "@/components/common/settings/SourcesPickerPanel.vue";
import { useAvailableLibraryDungeonCraftSources } from "@/composables/library/useEnabledSources";
import TabBar from "@/components/common/controls/TabBar.vue";

import DungeonCraftFeaturesTab from "@/components/dungeon-features/DungeonCraftFeaturesTab.vue";
import DungeonCraftTrapsTab from "@/components/dungeon-features/DungeonCraftTrapsTab.vue";
import DungeonCraftPuzzlesTab from "@/components/dungeon-features/DungeonCraftPuzzlesTab.vue";

const route  = useRoute();
const router = useRouter();
const { open: openGenerator } = useOpenGenerator();
const campaignStore = useCampaignStore();
const isAiEnabled = computed(() => campaignStore.isAiEnabled);
// Dungeon features, traps and loot tables are written by generators that put out a
// rules system's mechanics; the server refuses them in a Generic campaign (#934).
const { offers } = useGameSystem();
const rulesAiAvailable = computed(() => isAiEnabled.value && offers("rules-ai"));

type Tab = "features" | "traps" | "puzzles";
const TABS: { id: Tab; label: string }[] = [
  { id: "features", label: "Features" },
  { id: "traps",    label: "Traproom" },
  { id: "puzzles",  label: "Enigmarium" },
];

// A tab this page no longer has (roll-tables, loot-tables, ... are redirected by the
// route, see router/dungeonCraftRedirect.ts) falls back to Features.
const VALID_TABS: Tab[] = TABS.map((t) => t.id);
const rawTab = route.query.tab as string | undefined;
const activeTab = ref<Tab>(
  VALID_TABS.includes(rawTab as Tab) ? (rawTab as Tab) : "features",
);

// One layout choice per list tab, under the key DungeonCraftEntityGrid reads.
const TAB_LAYOUTS = {
  features: useListLayout("dungeon-features", "grid"),
  traps: useListLayout("traps", "grid"),
  puzzles: useListLayout("puzzles", "grid"),
} as const;

const activeLayout = computed<ListLayout>({
  get: () => TAB_LAYOUTS[activeTab.value].value,
  set: (value) => {
    TAB_LAYOUTS[activeTab.value].value = value;
  },
});

const { data: availableSourceData, isLoading: sourcesLoading } = useAvailableLibraryDungeonCraftSources();

const MANUAL_PAGE_BY_TAB: Record<Tab, string> = {
  features: "dungeon-craft-features",
  traps: "dungeon-craft-traps",
  puzzles: "dungeon-craft-puzzles",
};
const manualPage = computed(() => MANUAL_PAGE_BY_TAB[activeTab.value]);

function setActiveTab(tab: Tab) {
  activeTab.value = tab;
  router.replace({ query: tab === "features" ? {} : { tab } });
}
</script>
