<template>
  <div class="flex flex-col gap-4" data-testid="familiar-shelf">
    <section v-for="group in groups" :key="group.id" class="flex flex-col gap-1.5" :aria-label="group.label">
      <h3 class="text-eyebrow font-semibold text-gold-500">{{ group.label }}</h3>
      <AppButton
        v-for="row in group.rows"
        :key="row.id"
        variant="subtle"
        size="body"
        block
        class="justify-start gap-2.5 text-left"
        :class="isMobile ? 'min-h-11' : ''"
        :data-testid="`shelf-row-${row.id}`"
        @click="row.open()"
      >
        <component :is="row.icon" v-if="row.icon" class="size-4 shrink-0 text-primary" />
        <span class="min-w-0 flex-1 truncate text-foreground">
          <span class="font-semibold">{{ row.label }}</span>
          <span v-if="row.hint" class="ml-2 text-caption text-muted-foreground">{{ row.hint }}</span>
        </span>
        <AppButton v-if="row.ai" as="span" variant="tinted" size="xs" tone="info" emphasis="outline" label="AI" data-testid="shelf-ai" />
      </AppButton>
      <AppButton v-if="group.more > 0" variant="link" size="inline" class="self-start" :label="`Show all (${group.more} more)`" data-testid="shelf-more-make" @click="allAi = true" />
    </section>

    <section class="flex flex-col gap-1.5" :aria-label="SHELF_GROUP_LABEL.roll">
      <h3 class="text-eyebrow font-semibold text-gold-500">{{ SHELF_GROUP_LABEL.roll }}</h3>
      <p v-if="tables.failed.value" role="alert" class="text-caption text-destructive">{{ player ? "The roll tables could not be read." : "Your roll tables could not be read." }}</p>
      <ListSkeleton v-else-if="!tables.loaded.value" variant="rows" :count="4" :columns="1" />
      <template v-else>
        <p v-if="player && listed.length === 0 && search.trim() === ''" class="text-caption text-muted-foreground" data-testid="shelf-no-tables">Your DM hasn't shared any tables with you yet.</p>
        <p v-else-if="listed.length === 0 && search.trim() === ''" class="text-caption text-muted-foreground" data-testid="shelf-no-tables">
          No roll tables yet.
          <AppButton variant="link" size="inline-caption" label="Make one in Dungeon Craft" to="/dungeon-craft?tab=roll-tables" />
        </p>
        <div v-if="everything.length > 0" class="relative">
          <IconSearch class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <AppInput ref="searchBox" v-model="search" tone="default" size="body" class="pl-7" placeholder="Search tables…" aria-label="Search roll tables" data-testid="shelf-table-search" />
        </div>
        <AppButton
          v-for="row in tableRows"
          :key="row.id"
          variant="subtle"
          size="body"
          block
          class="justify-start gap-2.5 text-left"
          :class="isMobile ? 'min-h-11' : ''"
          data-testid="shelf-table"
          @click="ui.openTable(row.id)"
        >
          <IconDice class="size-4 shrink-0 text-primary" />
          <span class="min-w-0 flex-1 truncate">
            <span class="font-semibold text-foreground">{{ row.name }}</span>
            <span v-if="row.from" class="ml-2 text-caption text-muted-foreground">· {{ row.from }}</span>
          </span>
        </AppButton>
        <!-- A culture is built from, not rolled: found here by name, it opens the Name card with it picked. -->
        <AppButton
          v-for="row in cultureRows"
          :key="row.id"
          variant="subtle"
          size="body"
          block
          class="justify-start gap-2.5 text-left"
          :class="isMobile ? 'min-h-11' : ''"
          data-testid="shelf-culture"
          @click="ui.openNames(row.id)"
        >
          <IconPen class="size-4 shrink-0 text-primary" />
          <span class="min-w-0 flex-1 truncate">
            <span class="font-semibold text-foreground">{{ row.name }}</span>
            <span v-if="row.from" class="ml-2 text-caption text-muted-foreground">· {{ row.from }}</span>
          </span>
          <AppButton as="span" variant="tinted" size="xs" tone="info" emphasis="outline" label="Names" data-testid="shelf-culture-hint" />
        </AppButton>
        <p v-if="search.trim() !== '' && matching.length === 0 && cultureRows.length === 0" class="text-caption text-muted-foreground">No table matches "{{ search.trim() }}".</p>
        <AppButton v-if="hiddenTables > 0" variant="link" size="inline" class="self-start" :label="`Show all (${hiddenTables} more)`" data-testid="shelf-more-tables" @click="allTables = true" />
        <p v-if="player && listed.length > 0" class="text-caption italic text-muted-foreground" data-testid="shelf-dm-chooses">Your DM chooses which tables you can roll.</p>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
/**
 * The Familiar's shelf (#1449, design "Grimoire works without AI" frames 01 and 09): what can be made, and every roll
 * table, before a word is said. Without words it is the whole Familiar. The rows come from `lib/familiarShelf`; the
 * tables are the campaign's ("yours") and then the switched-on books', each under its book's name.
 *
 * A player's shelf (`audience="player"`, round 6, frame 10) makes a name, a trinket or a backstory hook and rolls only
 * the tables the DM shares: no book's table is listed, and nothing on it leads to a model.
 */
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import type { AppInputHandle } from "@/components/common/controls/fieldVariants";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useIsMobile } from "@/composables/useBreakpoint";
import { isCultureTable } from "@/lib/dungeon-features/cultureEditor";
import { isLibraryId, shadowByName } from "@/lib/dungeon-features/library";
import { SHELF_GROUP_LABEL, shelfRows, type ShelfGroup } from "@/lib/familiarShelf/shelf";
import { playerShelfRows } from "@/lib/familiarShelf/playerRows";
import { IconDice, IconPen, IconSearch } from "@/lib/icons";
import { useAskUiStore } from "@/stores/ui/ask";

/** How many AI rows and how many tables show before "Show all". */
const AI_ROWS_SHOWN = 5;
const TABLES_SHOWN = 8;

const { words, audience = "dm" } = defineProps<{
  /** A model may be asked here: the AI rows are offered, and the composer (not the table search) takes the keyboard. */
  words: boolean;
  audience?: "dm" | "player";
}>();
const player = computed(() => audience === "player");

const ui = useAskUiStore();
const isMobile = useIsMobile();
const { offers } = useGameSystem();
const generator = useOpenGenerator();
const { labelFor } = useSourceTitles();
const tables = useFamiliarTables();

const allAi = ref(false);
const allTables = ref(false);
// A search over candidates, not a filter of a list on the page: it lives and dies with the shelf.
const search = ref("");

const rows = computed(() => player.value
  ? playerShelfRows({ openNames: () => ui.openNames(), openPlayerRoller: (id) => ui.openPlayerRoller(id) })
  : shelfRows({ canAskInWords: words, offers, openGenerator: (id) => generator.open(id), openNames: () => ui.openNames(), openRoller: (id) => ui.openRoller(id), openWeather: () => ui.openWeather(), openAdvisor: (id) => ui.openAdvisor(id) }));
const groups = computed(() =>
  (["make", "advise", "roll"] as ShelfGroup[]).flatMap((id) => {
    const all = rows.value.filter((r) => r.group === id);
    if (all.length === 0) return [];
    let ai = 0;
    const shown = allAi.value ? all : all.filter((r) => !r.ai || ++ai <= AI_ROWS_SHOWN);
    return [{ id, label: SHELF_GROUP_LABEL[id], rows: shown, more: all.length - shown.length }];
  }),
);

/** The DM's own first, then the books'; an own table of the same name hides the book's. */
const everything = computed(() => {
  // `own` is what the DM shares when a player reads it; the books are there to resolve a nested roll, not to be offered.
  if (player.value) return tables.own.value.map((t) => ({ id: t.id, name: t.name, from: "shared by your DM", culture: isCultureTable(t) }));
  const all = shadowByName(tables.library.value, tables.own.value);
  return [...all.filter((t) => !isLibraryId(t.id)), ...all.filter((t) => isLibraryId(t.id))].map((t) => ({
    id: t.id,
    name: t.name,
    from: "source" in t ? labelFor(t.source) : "yours",
    culture: isCultureTable(t),
  }));
});
/** What can be rolled: a culture is built from in the Name card, never rolled as a table. */
const listed = computed(() => everything.value.filter((t) => !t.culture));
/** The cultures whose name matches the search: not listed unasked, so eleven of them do not bury the tables. */
const cultureRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q === "" ? [] : everything.value.filter((t) => t.culture && t.name.toLowerCase().includes(q));
});
const matching = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q === "" ? listed.value : listed.value.filter((t) => t.name.toLowerCase().includes(q));
});
const tableRows = computed(() => (allTables.value || search.value.trim() !== "" ? matching.value : matching.value.slice(0, TABLES_SHOWN)));
const hiddenTables = computed(() => matching.value.length - tableRows.value.length);

// `mod+j` with no composer lands in the table search. Not on a phone, where opening would raise the keyboard over the shelf.
const searchBox = useTemplateRef<AppInputHandle>("searchBox");
let answered = 0;
watch(
  [() => ui.focusRequest, searchBox],
  async ([request, box]) => {
    if (words || isMobile.value || box === null || request === answered) return;
    answered = request;
    await nextTick();
    box.focus();
  },
  { immediate: true },
);
</script>
