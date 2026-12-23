<template>
  <ListPageLayout title="Encounters" description="Build and run combat encounters">
    <template #title-suffix>
      <ManualHelpLink page="encounter-builder" />
    </template>

    <template #actions>
      <ListActionButton
        :icon="IconDiceRoll"
        label="Roll"
        tooltip="Roll a wilderness encounter from tables"
        data-testid="wilderness-roll"
        @click="rollWilderness"
      />
      <ListActionButton
        v-if="canGenerate"
        :icon="IconGenerate"
        label="Generate"
        data-testid="encounter-generate"
        @click="generate"
      />
      <ListCreateButton
        label="New Encounter"
        quick="encounter"
        mobile-label="Encounter"
        @click="handleNew"
      />
      <ListLayoutToggle v-model="layout" />
    </template>

    <template #filters>
      <ListFilterBar
        :has-active-filters="encountersUi.encountersHasActiveFilters"
        @clear="encountersUi.resetEncountersFilters()"
      >
        <ListSearchInput v-model="encountersUi.encountersSearch" placeholder="Search encounters…" />
        <ListFilterSelect
          v-model="encountersUi.encountersFilterQuestId"
          aria-label="Quest filter"
        >
          <option value="all">All quests</option>
          <option value="unassigned">Unassigned</option>
          <option v-for="q in quests" :key="q.id" :value="q.id">{{ q.title }}</option>
        </ListFilterSelect>
        <!--
          Active/All toggle — the IconCheckDouble icon alone is ambiguous between
          the two states, so the visible label carries the "Active" / "All"
          information. Tooltip describes the action the next tap would take.
          Primary variant when filtering-to-active so it reads as "on".
        -->
        <AppButton
          size="md"
          :icon="IconCheckDouble"
          :label="encountersUi.encountersHideFinished ? 'Active' : 'All'"
          :tooltip="encountersUi.encountersHideFinished ? 'Show all encounters' : 'Hide finished encounters'"
          :variant="encountersUi.encountersHideFinished ? 'primary' : 'subtle'"
          @click="encountersUi.encountersHideFinished = !encountersUi.encountersHideFinished"
        />
      </ListFilterBar>
    </template>

    <EncounterList />
  </ListPageLayout>

  <PaywallModal v-model="showPaywall" resource="encounters" />
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useRouter } from "vue-router";
import { IconCheckDouble, IconDiceRoll, IconGenerate } from '@/lib/icons';
import ListPageLayout from "@/components/common/list/ListPageLayout.vue";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ListFilterBar from "@/components/common/list/ListFilterBar.vue";
import ListFilterSelect from "@/components/common/list/ListFilterSelect.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import { useListLayout } from "@/composables/useListLayout";
import EncounterList from "@/components/encounters/EncounterList.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useEncountersUiStore } from "@/stores/ui/encounters";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useCampaignStore } from "@/stores/campaign";
import { useQuests } from "@/composables/quests/useQuests";
import { useQuota } from "@/composables/billing/useQuota";

const router = useRouter();
const encountersUi = useEncountersUiStore();
const layout = useListLayout("encounters", "grid");
const { open: openGenerator } = useOpenGenerator();
const campaignStore = useCampaignStore();
const canGenerate = computed(() => campaignStore.canGenerate);
const { data: quests } = useQuests();
const { canCreate } = useQuota("encounters");
const showPaywall = ref(false);

/** The encounter's card in the Familiar, set where the party is (the place the generator rolls its creatures from). */
function generate() {
  const place = campaignStore.activeCampaign?.current_location_id ?? null;
  openGenerator("encounter", place === null ? {} : { inputs: { location_id: place } });
}

/** The free wilderness roll, at every AI setting, from the same place the party is. */
function rollWilderness() {
  const place = campaignStore.activeCampaign?.current_location_id ?? null;
  openGenerator("wilderness", place === null ? {} : { inputs: { location_id: place } });
}

function handleNew() {
  if (!canCreate.value) { showPaywall.value = true; return; }
  router.push("/encounters/new");
}
</script>
