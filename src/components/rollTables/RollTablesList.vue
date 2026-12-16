<template>
  <DungeonCraftEntityGrid
    :items="rollTables"
    :is-loading="rollTablesLoading"
    v-model:search="rollTablesSearch"
    :shown="filteredRollTables"
    :item-key="rollTableKey"
    list-key="roll-tables"
    search-placeholder="Search roll tables…"
    no-match-text="No roll tables match your filter."
    empty-icon="Dices"
    empty-title="No roll tables yet"
    :empty-description="emptyDescription"
    empty-action-label="New Roll Table"
    table="roll_tables"
    :ids="rollTableFilteredIds"
    copy-label="roll table"
    @empty-action="router.push('/roll-tables/new')"
  >
    <template #filters>
      <AppSelect
        v-model="rollTablesDieFilter"
        tone="card"
        size="body"
        weight="normal"
      >
        <option value="">All Dice</option>
        <option v-for="d in ROLL_TABLE_DICE" :key="d" :value="d">{{ d }}</option>
        <option value="weighted">Weighted</option>
      </AppSelect>
      <AppButton
        v-if="rollTablesUi.rollTablesHasActiveFilters"
        variant="subtle"
        size="body"
        label="Clear"
        @click="rollTablesUi.resetRollTableFilters()"
      />
    </template>
    <template #card="{ item: t, selecting, isSelected, toggle }">
      <BulkSelectableCard
        :selected="isSelected(t.id)"
        :selecting="selecting && !isLibraryTable(t)"
        @toggle="toggle(t.id)"
      >
        <div class="relative h-full">
        <AppButton
          variant="subtle"
          size="body"
          surface="card"
          block
          class="h-full flex-col items-start justify-start rounded-lg p-3 text-left"
          :to="`/roll-tables/${t.id}`"
        >
          <!-- The badges drop below the name on a narrow card rather than squeeze it to a word a line. -->
          <div class="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 mb-1 w-full">
            <h3 class="min-w-20 flex-1 text-heading-sm font-bold text-foreground leading-tight">{{ t.name }}</h3>
            <div class="flex min-w-0 flex-wrap items-center gap-1">
              <SourceBadge :source="isLibraryTable(t) ? t.source : undefined" class="max-w-22 truncate" />
              <span class="text-label px-1.5 py-0.5 rounded bg-primary/10 text-primary font-semibold">{{ badgeLabel(t) }}</span>
            </div>
          </div>
          <p v-if="t.description" class="text-caption text-muted-foreground italic line-clamp-2">{{ t.description }}</p>
          <p class="text-caption-sm text-muted-foreground mt-2" :class="isCultureTable(t) ? 'pr-24' : 'pr-16'">{{ t.entries.length }} {{ t.entries.length === 1 ? "entry" : "entries" }}</p>
        </AppButton>
        <!-- A sibling of the card button, never inside it: rolling is not opening (#1449). -->
        <AppButton
          v-if="canRoll && (!selecting || isLibraryTable(t))"
          variant="subtle"
          size="sm"
          :icon="IconDiceRoll"
          :label="isCultureTable(t) ? 'Names' : 'Roll'"
          :tooltip="rollLabel(t)"
          :aria-label="`${rollLabel(t)}: ${t.name}`"
          class="absolute bottom-2 right-2"
          @click="ask.openTable(t.id)"
        />
        </div>
      </BulkSelectableCard>
    </template>
    <!-- The row is the same link the card is, laid out as a line. -->
    <template #row="{ item: t, selecting, isSelected, toggle }">
      <BulkSelectableCard
        :selected="isSelected(t.id)"
        :selecting="selecting && !isLibraryTable(t)"
        @toggle="toggle(t.id)"
      >
        <div class="relative">
        <AppButton
          variant="subtle"
          size="body"
          surface="card"
          block
          class="justify-start gap-3 pr-24 rounded-lg p-4 text-left"
          :to="`/roll-tables/${t.id}`"
        >
          <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-muted">
            <IconDice class="h-5 w-5 text-muted-foreground/40" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-heading-xs font-bold text-foreground">{{ t.name }}</span>
            <span class="block text-label text-muted-foreground">
              <template v-if="tableBook(t)">{{ tableBook(t) }} · </template>{{ badgeLabel(t) }} · {{ t.entries.length }} {{ t.entries.length === 1 ? "entry" : "entries" }}
            </span>
          </span>
        </AppButton>
        <AppButton
          v-if="canRoll && (!selecting || isLibraryTable(t))"
          variant="subtle"
          size="sm"
          :icon="IconDiceRoll"
          :label="isCultureTable(t) ? 'Names' : 'Roll'"
          :tooltip="rollLabel(t)"
          :aria-label="`${rollLabel(t)}: ${t.name}`"
          class="absolute right-3 top-1/2 -translate-y-1/2"
          @click="ask.openTable(t.id)"
        />
        </div>
      </BulkSelectableCard>
    </template>
  </DungeonCraftEntityGrid>
</template>

<script setup lang="ts">
import { useDungeonCraftBooksOffered } from "@/composables/library/useEnabledSources";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import SourceBadge from "@/components/common/entity/SourceBadge.vue";
import { computed } from "vue";
import { isCultureTable } from "@/lib/dungeon-features/cultureEditor";
import { storeToRefs } from "pinia";
import { useRouter } from "vue-router";
import { useRollTablesUiStore } from "@/stores/ui/rollTables";
import { useLibraryRollTables, useRollTables } from "@/composables/dungeon-features/useRollTables";
import { isLibraryId, shadowByName } from "@/lib/dungeon-features/library";
import { ROLL_TABLE_DICE } from "@/types/rollTable.types";
import { IconDice, IconDiceRoll } from "@/lib/icons";
import { useCanOpenFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useAskUiStore } from "@/stores/ui/ask";
import type { LibraryRollTable, RollTable } from "@/types/rollTable.types";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import BulkSelectableCard from "@/components/common/list/BulkSelectableCard.vue";
import DungeonCraftEntityGrid from "@/components/dungeon-features/DungeonCraftEntityGrid.vue";

const router = useRouter();
const ask = useAskUiStore();
/** A name culture's parts build names rather than roll one by one, so its button says so (the dashboard's table card does too); on the card it reads "Names" to leave room for the entry count. */
const rollLabel = (t: { name_patterns?: readonly string[] | null }) => (isCultureTable(t) ? "Build names" : "Roll");

/** The Familiar needs an active campaign: without one a roll there would never land. */
const canRoll = useCanOpenFamiliar();

// An empty list with Grimoire's books on offer means none is switched on (#1060).
const booksOffered = useDungeonCraftBooksOffered();
const emptyDescription = computed(() =>
  booksOffered.value ? "Switch on a book from the book icon above, or create your own." : "Build a wandering monster table or two; the DM rolls live during play to surface what shows up.",
);

const { data: ownTables, isLoading: ownLoading } = useRollTables();
const { data: libraryTables, isLoading: libraryLoading } = useLibraryRollTables();
type RollTableEntryRow = RollTable | LibraryRollTable;
// Grimoire's tables beside the DM's own; an own table of the same name hides
// its library original (a "Use in campaign" copy keeps the name). Library rows
// are copied on use, so they are listed, never selected for bulk actions.
const rollTables = computed<RollTableEntryRow[] | undefined>(() =>
  ownTables.value && libraryTables.value ? shadowByName(libraryTables.value, ownTables.value) : undefined,
);
const rollTablesLoading = computed(() => ownLoading.value || libraryLoading.value);
const isLibraryTable = (t: RollTableEntryRow): t is LibraryRollTable => isLibraryId(t.id);
const { labelFor } = useSourceTitles();
/** The book a library table is from; an own table has none. */
const tableBook = (t: RollTableEntryRow) => (isLibraryTable(t) ? labelFor(t.source) : null);
// Filter state lives in the UI store so it survives opening a table and coming back.
const rollTablesUi = useRollTablesUiStore();
const { rollTablesSearch, rollTablesDieFilter } = storeToRefs(rollTablesUi);

const dieLabel = (t: RollTableEntryRow) => t.dice ?? "weighted";
/** What a card's badge says: a name culture is "Names" (#1449), whatever die filter it falls under. */
const badgeLabel = (t: RollTableEntryRow) => (t.name_patterns ? "Names" : dieLabel(t));

const rollTableKey = (table: RollTableEntryRow) => table.id;

const filteredRollTables = computed(() => {
  let list = rollTables.value ?? [];
  if (rollTablesDieFilter.value) list = list.filter((t) => dieLabel(t) === rollTablesDieFilter.value);
  const q = rollTablesSearch.value.toLowerCase().trim();
  if (q) list = list.filter((t) =>
    t.name.toLowerCase().includes(q) ||
    (t.description ?? "").toLowerCase().includes(q) ||
    t.tags.some((tag) => tag.toLowerCase().includes(q)),
  );
  return list;
});

// "Select all shown" reads every row passing the current filters (#875).
const rollTableFilteredIds = computed(() => filteredRollTables.value.filter((t) => !isLibraryTable(t)).map((t) => t.id));
</script>
