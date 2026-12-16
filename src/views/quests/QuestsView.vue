<template>
  <ListPageLayout
    title="Quest Log"
    :description="headerLine"
  >
    <template #title-suffix>
      <ManualHelpLink page="quest-log" />
    </template>

    <template #actions>
      <ListActionButton
        v-if="canGenerate"
        :icon="IconGenerate"
        label="Generate"
        @click="openGenerator('quest_hooks')"
      />
      <ListCreateButton
        label="New Quest"
        quick="quest"
        mobile-label="Quest"
        @click="handleNew"
      />
    </template>

    <template #filters>
      <ListFilterBar
        :has-active-filters="questsUi.questsHasActiveFilters"
        @clear="questsUi.resetQuestsFilters()"
      >
        <ListSearchInput
          v-model="questsUi.questsSearch"
          placeholder="Search quests…"
        />
        <AppButton
          :icon="IconParty"
          :label="filterCounts ? `Shown to players (${filterCounts.party})` : 'Shown to players'"
          :mobile-label="filterCounts ? `Shown ${filterCounts.party}` : 'Shown'"
          variant="subtle"
          size="md"
          :active="questsUi.questsPartyFilter"
          :aria-pressed="questsUi.questsPartyFilter"
          @click="questsUi.questsPartyFilter = !questsUi.questsPartyFilter"
        />
        <EntityCombobox
          v-if="entityOptions?.length"
          v-model="questsUi.questsEntityFilter"
          :options="entityOptions"
          placeholder="NPC, faction, or location…"
          class="min-w-48 max-w-full flex-1 sm:max-w-64 sm:flex-none"
        />
        <EntityCombobox
          v-if="arcOptions.length"
          v-model="questsUi.questsArcFilter"
          :options="arcOptions"
          placeholder="Any arc…"
          class="min-w-40 max-w-full flex-1 sm:max-w-56 sm:flex-none"
          data-testid="quest-arc-filter"
        />
        <AppButton
          v-if="boardSummaries !== undefined"
          :icon="IconWarning"
          :label="filterCounts ? `Prep gaps (${filterCounts.prepGaps})` : 'Prep gaps'"
          :mobile-label="filterCounts ? `Gaps ${filterCounts.prepGaps}` : 'Gaps'"
          variant="subtle"
          size="md"
          :active="questsUi.questsPrepGapsFilter"
          :aria-pressed="questsUi.questsPrepGapsFilter"
          @click="questsUi.questsPrepGapsFilter = !questsUi.questsPrepGapsFilter"
        />
        <AppButton
          v-if="boardSummaries !== undefined"
          :icon="IconLoot"
          :label="filterCounts ? `Loot pending (${filterCounts.pendingLoot})` : 'Loot pending'"
          :mobile-label="filterCounts ? `Loot ${filterCounts.pendingLoot}` : 'Loot'"
          variant="subtle"
          size="md"
          :active="questsUi.questsLootFilter"
          :aria-pressed="questsUi.questsLootFilter"
          @click="questsUi.questsLootFilter = !questsUi.questsLootFilter"
        />
        <!--
          View-toggle — reuses AppButton for consistent styling. Label
          stays visible on mobile because it complements the icon (without
          it the icon alone is ambiguous between Kanban/List).
        -->
        <AppButton
          size="md"
          variant="subtle"
          :icon="questsUi.questsIsKanban ? IconColumns : IconListView"
          :label="questsUi.questsIsKanban ? 'Kanban' : 'List'"
          :tooltip="
            questsUi.questsIsKanban ? 'Switch to list view' : 'Switch to kanban view'
          "
          @click="questsUi.questsIsKanban = !questsUi.questsIsKanban"
        />
      </ListFilterBar>
    </template>

    <!-- Where the party's levels come from, and which prepared fight will be wrong for the party by then (#1021 row 27). -->
    <QuestLevelPlan v-if="auth.isDM" class="mb-4" />
    <QuestList />
  </ListPageLayout>

  <PaywallModal v-model="showPaywall" resource="quests" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconColumns, IconGenerate, IconListView, IconLoot, IconParty, IconWarning } from '@/lib/icons';
import ListPageLayout from "@/components/common/list/ListPageLayout.vue";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import ListFilterBar from "@/components/common/list/ListFilterBar.vue";
import ListSearchInput from "@/components/common/list/ListSearchInput.vue";
import QuestList from "@/components/quests/board/QuestList.vue";
import QuestLevelPlan from "@/components/quests/levels/QuestLevelPlan.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useQuestsUiStore } from "@/stores/ui/quests";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import { useQuests, useCampaignQuestRefs, useQuestFilterEntities } from "@/composables/quests/useQuests";
import { useCanonArcs } from "@/composables/canon/useCanonArcs";
import { useQuestBoardSummaries } from "@/composables/quests/useQuestFlow";
import { countQuestBoardFilters, isQuestInSession } from "@/lib/quests/board";

const questsUi = useQuestsUiStore();
const { open: openGenerator } = useOpenGenerator();
const auth = useAuthStore();
const campaignStore = useCampaignStore();
const canGenerate = computed(() => campaignStore.canGenerate);
const { data: entityOptions } = useQuestFilterEntities();
const { data: allQuests } = useQuests();
// The arc facet (#1279 item 25): the story's acts, in the DM's order. The arcs are read only once a quest is filed in
// one (or the filter is already set), so a campaign that has never used arcs pays no request for the facet.
const anyQuestInArc = computed(() => (allQuests.value ?? []).some((q) => q.arc_id !== null) || questsUi.questsArcFilter !== "");
const { data: arcData } = useCanonArcs(() => anyQuestInArc.value);
const arcOptions = computed(() => (arcData.value ?? []).map((a) => ({ id: a.id, name: a.name })));
const { data: campaignRefs } = useCampaignQuestRefs();
const { data: boardSummaries } = useQuestBoardSummaries();
// Null until the quests arrive: counting an unanswered query as an empty one
// would put "(0)" on every chip, and "0 active" in the header, while a full
// campaign is still loading.
const filterCounts = computed(() => allQuests.value && countQuestBoardFilters(
  allQuests.value,
  {
    search: questsUi.questsSearch,
    partyOnly: questsUi.questsPartyFilter,
    entity: questsUi.questsEntityFilter,
    prepGapsOnly: questsUi.questsPrepGapsFilter,
    pendingLootOnly: questsUi.questsLootFilter,
    arc: questsUi.questsArcFilter,
  },
  { refs: campaignRefs.value ?? [], summaries: boardSummaries.value },
));
const { showPaywall, handleNew } = useCreateGate("quests", "/quests/new");

/**
 * Frame `07 Log`'s header line: "N active · N threads live across N quests ·
 * N prep gaps". Deliberately whole-campaign, not filtered — this is the
 * table's overall state, not a count of what the current search happens to
 * show, so it reads off `allQuests`/`boardSummaries` directly rather than
 * `filterCounts` (which composes with whatever filters are active).
 *
 * The mockup's line also names a next-session date ("… before Thursday").
 * No such field exists anywhere in the data — `SessionProposal.proposed_date`
 * is the nearest thing and is not "the next session" — so it is left out
 * rather than invented.
 */
const headerLine = computed(() => {
  const quests = allQuests.value;
  if (!quests) return undefined;
  const summaries = boardSummaries.value;
  const activeCount = quests.filter((quest) => quest.status === "active").length;
  let threadsLive = 0;
  let questsWithLiveThread = 0;
  let prepGapsTotal = 0;
  for (const quest of quests) {
    const summary = summaries?.[quest.id];
    if (!summary) continue;
    if (isQuestInSession(quest, summary) && summary.liveThreadCount > 0) {
      threadsLive += summary.liveThreadCount;
      questsWithLiveThread += 1;
    }
    prepGapsTotal += summary.prepGapCount;
  }
  return `${activeCount} active · ${threadsLive} thread${threadsLive === 1 ? "" : "s"} live across ${questsWithLiveThread} quest${questsWithLiveThread === 1 ? "" : "s"} · ${prepGapsTotal} prep gap${prepGapsTotal === 1 ? "" : "s"}`;
});
</script>
