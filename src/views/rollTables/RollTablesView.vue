<template>
  <PageHeader title="Roll Tables" description="Rumours, weather, encounters and any other table you roll on">
    <template #title-suffix>
      <ManualHelpLink page="roll-tables" />
    </template>

    <template #actions>
      <!-- Library books (#1060): opt-in per campaign, as the Bestiary's are. -->
      <SourcesPickerPanel
        title="Dungeon Craft Sources"
        cue-key="dungeon-craft"
        description="Enabled sources add their traps, features, puzzles and roll tables to Dungeon Craft. Nothing to download."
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
      <ListActionButton
        v-if="canGenerate"
        :icon="IconGenerate"
        label="Generate"
        @click="openGenerator('roll_table')"
      />
      <ListCreateButton
        label="New Roll Table"
        mobile-label="Roll Table"
        @click="router.push('/roll-tables/new')"
      />
      <ListLayoutToggle v-model="layout" />
    </template>

    <RollTablesList />
  </PageHeader>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { IconGenerate, IconLibrary } from "@/lib/icons";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useCampaignStore } from "@/stores/campaign";
import { useListLayout } from "@/composables/useListLayout";
import { useAvailableLibraryDungeonCraftSources } from "@/composables/library/useEnabledSources";
import PageHeader from "@/components/common/list/PageHeader.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SourcesPickerPanel from "@/components/common/settings/SourcesPickerPanel.vue";
import RollTablesList from "@/components/rollTables/RollTablesList.vue";

const router = useRouter();
const { open: openGenerator } = useOpenGenerator();
const campaignStore = useCampaignStore();
const canGenerate = computed(() => campaignStore.canGenerate);
// The same layout key RollTablesList's grid reads.
const layout = useListLayout("roll-tables", "grid");
const { data: availableSourceData, isLoading: sourcesLoading } = useAvailableLibraryDungeonCraftSources();
</script>
