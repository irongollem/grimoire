<template>
  <div class="spawn-panel">
    <div class="spawn-header" @click="showForm = !showForm">
      <span class="spawn-title">⚔ SPAWN COMBATANT</span>
      <span class="spawn-toggle">{{ showForm ? '▲' : '▼' }}</span>
    </div>
    <template v-if="showForm">
      <div class="spawn-tabs">
        <button class="spawn-tab" :class="{ 'spawn-tab-active': tab === 'monster' }" @click.stop="openTab('monster')">Monster</button>
        <button class="spawn-tab" :class="{ 'spawn-tab-active': tab === 'npc' }" @click.stop="openTab('npc')">NPC</button>
      </div>
      <div class="spawn-form">
        <EntityCombobox
          v-model="entityId"
          v-model:query="query"
          keep-query
          :empty-inline="nothingFound"
          :options="tab === 'monster' ? monsterOptions : npcOptions"
          :placeholder="tab === 'monster' ? 'Search monsters…' : 'Search NPCs…'"
          class="spawn-combobox"
        />
        <div class="spawn-controls">
          <div class="spawn-field spawn-faction-field">
            <label class="spawn-label">Faction</label>
            <EntityCombobox
              v-model="factionId"
              :options="factionOptions"
              placeholder="Faction…"
            />
          </div>
          <div v-if="!nothingFound" class="spawn-field">
            <label class="spawn-label">Count</label>
            <AppInput
              v-model.number="count"
              type="number"
              min="1"
              max="20"
              tone="muted"
              size="xs"
              align="center"
              :block="false"
              class="w-12 font-bold"
            />
          </div>
          <AppButton
            v-if="!nothingFound"
            variant="subtle"
            tone="primary"
            surface="muted"
            fill="muted"
            size="xs"
            :disabled="!entityId"
            label="+ Add"
            @click="handleAdd"
          />
        </div>
      </div>
      <!-- Nothing by that name: switch on a book that has it, or make it up on the spot (#1437). -->
      <div v-if="nothingFound" class="flex flex-col gap-3 px-3 pb-3">
        <p class="rounded-md border border-dashed border-border px-3 py-2 text-caption text-muted-foreground">
          No creature or NPC called “{{ query.trim() }}” in this campaign or its books.
        </p>
        <div v-if="offers.length" class="flex flex-wrap gap-2">
          <AppButton
            v-for="{ book, title } in offers"
            :key="book.source"
            variant="subtle"
            size="xs"
            :disabled="enableSource.isPending.value"
            :label="`Switch on ${title}`"
            @click="switchOn(book)"
          />
        </div>
        <MadeUpCreatureForm :query="query.trim()" :faction-id="factionId" @added="query = ''" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useMonsterIndex } from "@/composables/monsters/useMonsterIndex";
import { loadMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { useOffBookMatches, type OffBookMatch } from "@/composables/monsters/useOffBookMatches";
import { useEnableSource } from "@/composables/library/useEnabledSources";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { useToast } from "@/composables/useToast";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { useMadeUpDraftStore } from "@/stores/ui/madeUpDraft";
import MadeUpCreatureForm from "./MadeUpCreatureForm.vue";

const store = useEncounterRunStore();
const toast = useToast();
const madeUp = useMadeUpDraftStore();

const showForm = ref(true);
const tab = ref<"monster" | "npc">("monster");
const entityId = ref("");
const factionId = ref("enemy");
const count = ref(1);
// A local ref on purpose: an add-picker's search, not a filter over a list on the page.
const query = ref("");

// Each tab has its own list, so a pick does not carry across.
function openTab(next: "monster" | "npc") {
  if (next !== tab.value) entityId.value = "";
  tab.value = next;
}

// The Familiar answered with a creature the DM already has: select it, so "+ Add" fields that creature and not a copy.
watch(
  () => madeUp.pick,
  (pick) => {
    if (!pick) return;
    tab.value = pick.kind;
    entityId.value = pick.id;
    query.value = "";
    madeUp.clear();
  },
);

const factionOptions = computed(() =>
  store.factions.map((f) => ({ id: f.id, name: f.name })),
);

// The picker offers the slim index (this campaign's enabled monsters); the full
// row is read only for the one that gets spawned.
const { data: monsterIndex, isLoading: indexLoading } = useMonsterIndex();
const monsterOptions = computed(() =>
  (monsterIndex.value ?? []).map((m) => ({ id: m.id, name: m.name })),
);

// A plain async load rather than a watcher on a query: on a phone this panel
// lives in a sheet that unmounts when it closes, and a watcher would go with it,
// silently dropping a spawn the DM picked and swiped away from. The store is
// global, so the add lands whether or not the panel is still on screen. Art is
// merged in afterwards by the run surface, which reads every monster on the field.
async function spawnMonster(id: string, factionId: string, count: number) {
  const runFor = store.encounterId;
  let monster = store.availableMonsters.find((m) => m.id === id);
  if (!monster) {
    try {
      monster = (await loadMonstersByIds([id])).get(id);
    } catch (error) {
      toast.error(toast.fromError(error, "Couldn't load that monster."));
      return;
    }
    if (!monster) {
      toast.error("That monster could not be found.");
      return;
    }
    // The fight ended while the row was loading: nothing to add it to.
    if (store.encounterId !== runFor) return;
    const loaded = monster;
    if (!store.availableMonsters.some((m) => m.id === loaded.id)) store.availableMonsters.push(loaded);
  }
  store.addMonster(monster.id, factionId, count);
}

// Every NPC, stat block or not: one without joins on stand-in HP and AC, and
// takes the real numbers when the DM writes them (see `combatStats`).
const npcOptions = computed(() => store.availableNpcs.map((n) => ({ id: n.id, name: n.name })));

// Nothing under either tab by that name, and the bestiary has been read.
const nothingFound = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q || indexLoading.value) return false;
  return ![...monsterOptions.value, ...npcOptions.value].some((o) => o.name.toLowerCase().includes(q));
});

const { data: offBook } = useOffBookMatches(() => (nothingFound.value ? query.value : ""));
const { labelFor } = useSourceTitles();
const enableSource = useEnableSource();

// A book with no name to show is not offered: `labelFor` hands an unknown key back as it is.
const offers = computed(() =>
  (offBook.value ?? []).flatMap((book) => {
    const title = labelFor(book.source, book.source_title);
    return title && title !== book.source ? [{ book, title }] : [];
  }),
);

function switchOn(book: OffBookMatch) {
  enableSource.mutate(
    { source_slug: book.source, source_title: book.source_title },
    { onError: (error) => toast.error(toast.fromError(error, "Couldn't switch that book on.")) },
  );
}

function handleAdd() {
  if (!entityId.value) return;
  if (tab.value === "monster") {
    void spawnMonster(entityId.value, factionId.value, count.value);
  } else {
    store.addNpc(entityId.value, factionId.value, count.value);
  }
  entityId.value = "";
}
</script>

<style scoped>
@reference "@/assets/main.css";

.spawn-panel {
  border-top: 1px solid theme(colors.border / 60%);
  flex-shrink: 0;
}

.spawn-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 0.75rem;
  background: theme(colors.muted / 20%);
  cursor: pointer;
  user-select: none;
  gap: 0.5rem;
}
.spawn-header:hover {
  background: theme(colors.muted / 40%);
}

.spawn-title {
  font-family: var(--font-cinzel, serif);
  font-size: 0.625rem;
  font-weight: 700;
  color: theme(colors.muted-foreground / 100%);
  letter-spacing: 0.1em;
}

.spawn-toggle {
  font-size: 0.625rem;
  color: theme(colors.muted-foreground / 100%);
}

.spawn-tabs {
  display: flex;
  border-bottom: 1px solid theme(colors.border / 100%);
}
.spawn-tab {
  flex: 1;
  padding: 0.3rem 0.5rem;
  font-family: var(--font-cinzel, serif);
  font-size: 0.5625rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: theme(colors.muted-foreground / 100%);
  background: transparent;
  border: none;
  cursor: pointer;
  transition: all 0.15s;
}
.spawn-tab:hover {
  color: theme(colors.foreground / 100%);
  background: theme(colors.muted / 30%);
}
.spawn-tab-active {
  color: theme(colors.foreground / 100%);
  background: theme(colors.muted / 30%);
  border-bottom: 2px solid theme(colors.primary / 100%);
}

/* Horizontal layout in the wider main area */
.spawn-form {
  display: flex;
  align-items: flex-end;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  flex-wrap: wrap;
}

.spawn-combobox {
  flex: 1;
  min-width: 11.25rem;
}

.spawn-controls {
  display: flex;
  align-items: flex-end;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.spawn-field {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.spawn-label {
  font-family: var(--font-cinzel, serif);
  font-size: 0.5625rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: theme(colors.muted-foreground / 100%);
  white-space: nowrap;
}

.spawn-faction-field {
  min-width: 10rem;
}
</style>
