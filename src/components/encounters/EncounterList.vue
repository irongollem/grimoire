<template>
  <div>
    <ListSkeleton
      v-if="isLoading"
      :variant="layout === 'rows' ? 'tiles' : 'text'"
      :columns="layout === 'rows' ? 1 : 2"
      :count="6"
    />

    <EmptyState
      v-else-if="!filtered.length && !search && questFilter === 'all'"
      title="No encounters yet"
      description="Build encounters to plan combat: monsters, factions, difficulty analysis, and live tracking."
    >
      <template #icon><IconNavEncounters class="h-16 w-16" /></template>
      <template #action>
        <AppButton variant="primary" size="lg" label="Build your first encounter" @click="handleNew" />
      </template>
    </EmptyState>

    <p
      v-else-if="!filtered.length"
      class="text-center text-body text-muted-foreground italic py-12"
    >
      No encounters match your search.
    </p>

    <EntityCollection
      v-else
      :items="filtered"
      :item-key="encounterKey"
      :layout="layout"
      :grid-columns="columns"
      :grid-row-estimate="ENCOUNTER_ROW_PX"
    >
      <template #row="{ item: encounter }">
        <EntityListRow
          :to="`/encounters/${encounter.id}`"
          :title="encounter.name"
          :subtitle="namesPending(encounter) ? null : encounterRoster(encounter)"
          :fallback-icon="IconNavEncounters"
          :tags="[encounterStatusLabel(encounter)]"
          :locked="lockedIds.has(encounter.id)"
        >
          <template v-if="!lockedIds.has(encounter.id)" #actions>
            <EncounterListActions
              compact
              :encounter-id="encounter.id"
              :encounter-name="encounter.name"
              v-bind="fightProps(encounter)"
            />
          </template>
        </EntityListRow>
      </template>
      <template #card="{ item: encounter }">
        <article
          class="group relative flex flex-col gap-2.5 rounded-lg border border-border bg-card px-4.5 py-4 transition-colors hover:border-primary/50"
        >
          <!-- Card link overlay (disabled for locked items) -->
          <RouterLink
            v-if="!lockedIds.has(encounter.id)"
            :to="`/encounters/${encounter.id}`"
            :aria-label="encounter.name"
            class="absolute inset-0 z-2"
          />

          <!-- Locked overlay for over-quota items -->
          <div
            v-if="lockedIds.has(encounter.id)"
            class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 rounded-lg bg-background/80 backdrop-blur-sm"
          >
            <IconLock class="h-4 w-4 text-muted-foreground" />
            <p class="text-label font-semibold text-muted-foreground">Locked</p>
            <RouterLink to="/billing" class="text-label text-primary/80 hover:text-primary transition-colors">
              Upgrade to access
            </RouterLink>
          </div>

          <div class="flex items-baseline justify-between gap-2">
            <h3 class="line-clamp-1 flex-1 text-heading-xs font-bold leading-tight text-foreground">
              {{ encounter.name }}
            </h3>
            <span
              v-if="encounter.is_finished"
              class="flex shrink-0 items-center gap-1 text-eyebrow font-bold uppercase text-muted-foreground"
            >
              <IconCheckDouble class="h-3 w-3" />
              Done
            </span>
            <span
              v-else-if="cardState(encounter).kind === 'live'"
              class="flex shrink-0 items-center gap-1.5 text-eyebrow font-bold uppercase text-ink-success"
            >
              <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-tone-success" />
              Live
            </span>
            <span
              v-else-if="cardState(encounter).kind === 'paused'"
              class="shrink-0 text-eyebrow font-bold uppercase text-muted-foreground"
            >
              {{ pausedLabel(encounter) }}
            </span>
            <span
              v-else
              class="shrink-0 text-eyebrow font-bold uppercase"
              :class="DIFFICULTY_INK[encounterDifficultyLabel(encounter)]"
            >
              {{ encounterDifficultyLabel(encounter) }}
            </span>
          </div>

          <SkeletonBlock v-if="namesPending(encounter)" class="h-4 w-2/3" />
          <p v-else-if="encounterRoster(encounter)" class="line-clamp-2 text-body text-muted-foreground">
            {{ encounterRoster(encounter) }}
          </p>

          <div v-if="!lockedIds.has(encounter.id)" class="relative z-10 mt-auto self-start">
            <EncounterListActions
              :encounter-id="encounter.id"
              :encounter-name="encounter.name"
              v-bind="fightProps(encounter)"
            />
          </div>
        </article>
      </template>
    </EntityCollection>

    <p
      v-if="filtered.length"
      class="mt-4 text-caption text-muted-foreground italic text-right"
    >
      {{ filtered.length }} of {{ encounters?.length ?? 0 }} encounters
    </p>
  </div>

  <PaywallModal v-model="showPaywall" resource="encounters" />
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useRouter } from "vue-router";
import { IconCheckDouble, IconLock, IconNavEncounters } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import { useEncounters } from "@/composables/encounters/useEncounters";
import { useRunningEncounters } from "@/composables/encounters/useEncounterLive";
import { difficultyLookups, encounterDifficulty } from "@/lib/encounters/difficulty";
import type { DifficultyLabel, EncounterListRow } from "@/types/encounter.types";
import { lockedEncounterIds } from "@/lib/encounters/lockedEncounters";
import { rosterLine } from "@/lib/encounters/rosterLine";
import { fightCardState } from "@/lib/encounters/liveFight";
import EncounterListActions from "@/components/encounters/EncounterListActions.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { encounterMonsterIds } from "@/lib/encounters/monsterIds";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useAllCampaignCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useTrapResolver } from "@/composables/dungeon-features/useTraps";
import { useEncounterQuestLinks } from "@/composables/quests/useQuests";
import { useEncountersInRollTables } from "@/composables/dungeon-features/useRollTables";
import { useEncountersUiStore } from "@/stores/ui/encounters";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import EntityCollection from "@/components/common/list/EntityCollection.vue";
import EntityListRow from "@/components/common/entity/EntityListRow.vue";
import { useListLayout } from "@/composables/useListLayout";
import { useBreakpointColumns } from "@/composables/useGridColumns";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useQuota } from "@/composables/billing/useQuota";

const router = useRouter();
const { canCreate, quota: encounterQuota } = useQuota("encounters");
const showPaywall = ref(false);

function handleNew() {
  if (!canCreate.value) { showPaywall.value = true; return; }
  router.push("/encounters/new");
}

const encountersUi = useEncountersUiStore();

// Two across at most, so a card has room for its roster line and both buttons.
const columns = useBreakpointColumns({ base: 1, sm: 2 });
// The page header's toggle writes the same key.
const layout = useListLayout("encounters", "grid");
const encounterKey = (encounter: EncounterListRow) => encounter.id;

// Card height before it is measured (px): a name, one line and a 44px button on a phone. It decides where a
// restored scroll lands, since coming back from a detail re-renders every unmeasured row above the viewport.
const ENCOUNTER_ROW_PX = 144;
const search = computed(() => encountersUi.encountersSearch);
const hideFinished = computed(() => encountersUi.encountersHideFinished);
const questFilter = computed(() => encountersUi.encountersFilterQuestId);

const { data: encounters, isLoading } = useEncounters();
const { data: npcs, isLoading: npcsLoading } = useNpcs();
const { data: party } = useActiveParty();
const { data: characterClasses } = useAllCampaignCharacterClasses();
const { data: companions } = useCompanions();
// Difficulty labels resolve each listed encounter's stored combatant.monster_id
// (and its companions' source monsters): exactly those rows, in one read, with no
// scope filter so a monster scoped elsewhere still counts.
const { data: monsters, isLoading: monstersLoading } = useMonstersByIds(() => {
  const list = encounters.value ?? [];
  const fielded = new Set(list.flatMap((e) => e.companion_ids));
  return encounterMonsterIds(
    list.flatMap((e) => e.combatants),
    (companions.value ?? []).filter((c) => fielded.has(c.id)),
  );
});
// Difficulty needs the CR of the traps the listed encounters cite, nothing else.
const { byId: trapsById } = useTrapResolver(
  () => ({ includeAllScopes: true }),
  () => (encounters.value ?? []).flatMap((e) => e.library_trap_ids),
);
const { data: questLinks } = useEncounterQuestLinks();
const { isEncounterRunning, underwayRound, isEncounterTestRun, firstRunning } = useRunningEncounters();
const rollTableEncounterIds = useEncountersInRollTables();

// "Assigned" = linked to at least one quest OR cited by at least one roll table.
// The Unassigned filter hides any encounter that's claimed by either, so a DM
// only sees orphans they still need to slot somewhere.
const linkedEncounterIds = computed(() => {
  const ids = new Set<string>(rollTableEncounterIds.value);
  for (const link of questLinks.value ?? []) ids.add(link.encounterId);
  return ids;
});

// Map from questId → Set of encounter IDs
const questEncounterMap = computed(() => {
  const map = new Map<string, Set<string>>();
  for (const link of questLinks.value ?? []) {
    if (!map.has(link.questId)) map.set(link.questId, new Set());
    map.get(link.questId)!.add(link.encounterId);
  }
  return map;
});

const filtered = computed(() => {
  let list = encounters.value ?? [];
  if (hideFinished.value) list = list.filter((e) => !e.is_finished);
  if (search.value.trim()) {
    const q = search.value.trim().toLowerCase();
    list = list.filter((e) => e.name.toLowerCase().includes(q));
  }
  if (questFilter.value === "unassigned") {
    list = list.filter((e) => !linkedEncounterIds.value.has(e.id));
  } else if (questFilter.value !== "all") {
    const ids = questEncounterMap.value.get(questFilter.value) ?? new Set<string>();
    list = list.filter((e) => ids.has(e.id));
  }
  return list;
});

const lockedIds = computed(() => lockedEncounterIds(encounters.value ?? [], encounterQuota.value));

const npcsById = computed(() => new Map((npcs.value ?? []).map((n) => [n.id, n])));

function encounterRoster(encounter: EncounterListRow): string {
  return rosterLine(encounter.combatants, encounter.party_member_ids.length, (slot) => {
    if (slot.npc_id) return npcsById.value.get(slot.npc_id)?.name;
    return slot.monster_id ? monsters.value.get(slot.monster_id)?.name : undefined;
  });
}

// A line missing half its creatures reads as the whole roster, so wait for the names it needs.
function namesPending(encounter: EncounterListRow): boolean {
  return encounter.combatants.some(
    (c) => !c.custom_name && ((!!c.monster_id && monstersLoading.value) || (!!c.npc_id && npcsLoading.value)),
  );
}

// The same calculation the encounter's own page uses, so the two never
// disagree (`lib/encounters/difficulty`).
const difficultyRows = computed(() =>
  difficultyLookups({
    monsters: [...monsters.value.values()],
    npcs: npcs.value ?? [],
    party: party.value ?? [],
    characterClasses: characterClasses.value ?? [],
    companions: companions.value ?? [],
    traps: [...trapsById.value.values()],
  }),
);

const DIFFICULTY_INK: Record<DifficultyLabel, string> = {
  Trivial: "text-muted-foreground",
  Easy: "text-muted-foreground",
  Medium: "text-ink-success",
  Hard: "text-ink-caution",
  Deadly: "text-destructive",
  Legendary: "text-destructive",
};

function encounterDifficultyLabel(encounter: EncounterListRow): DifficultyLabel {
  return encounterDifficulty(encounter, difficultyRows.value).label;
}

// The card's corner badge as a row tag: finished, live, in progress, or the difficulty.
function encounterStatusLabel(encounter: EncounterListRow): string {
  if (encounter.is_finished) return "Done";
  const state = cardState(encounter);
  if (state.kind === "live" || state.kind === "paused") return state.chip;
  return encounterDifficultyLabel(encounter);
}

// One fight is live at a time (#1437): the live one is "Live", every other one past round 0 is paused.
const liveEncounterId = computed(() => firstRunning.value?.encounter_id ?? null);

function fightProps(encounter: EncounterListRow) {
  const otherLive = liveEncounterId.value !== null && liveEncounterId.value !== encounter.id
    ? (encounters.value ?? []).find((e) => e.id === liveEncounterId.value)
    : undefined;
  return {
    round: underwayRound(encounter.id),
    live: isEncounterRunning(encounter.id),
    testRun: isEncounterTestRun(encounter.id),
    otherLiveName: otherLive?.name ?? null,
    finished: !!encounter.is_finished,
  };
}

function cardState(encounter: EncounterListRow) {
  return fightCardState(fightProps(encounter));
}

function pausedLabel(encounter: EncounterListRow): string {
  const state = cardState(encounter);
  return state.kind === "paused" ? state.chip : "";
}
</script>
