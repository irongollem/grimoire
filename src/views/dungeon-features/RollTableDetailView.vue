<template>
  <!-- A library table opens read only; "Use in campaign" lands on the copy -->
  <LibraryRollTableSheet
    v-if="libraryId"
    :table-id="libraryId"
    @done="router.push('/roll-tables')"
    @used="router.replace(`/roll-tables/${$event}`)"
  />
  <div v-else>
    <!-- Action bar -->
    <div class="flex items-center justify-between gap-2 mb-4">
      <h2 class="text-heading font-bold text-foreground">
        {{ heading }}
      </h2>
      <div class="flex items-center gap-2">
        <!-- View mode actions -->
        <template v-if="!isNew && !editMode">
          <AppButton
            variant="destructive"
            size="sm"
            :disabled="isDeleting"
            :label="isDeleting ? 'Deleting…' : 'Delete'"
            @click="onDelete"
          />
          <AppButton
            v-if="table"
            variant="subtle"
            size="sm"
            :icon="IconCopy"
            label="Copy to campaign…"
            @click="openCopy"
          />
          <!-- #1212: the same list, sent to the players as a question. -->
          <AppButton
            v-if="table && activeCampaignId && !isCulture"
            variant="subtle"
            size="sm"
            :icon="IconSend"
            label="Send to the table"
            :disabled="table.entries.length === 0"
            @click="askOpen = true"
          />
          <AppButton
            variant="primary"
            size="md"
            :icon="IconEdit"
            label="Edit"
            @click="editMode = true"
          />
        </template>
        <!-- Edit mode actions -->
        <template v-else-if="!isNew">
          <AppButton
            variant="ghost"
            size="inline"
            label="Cancel"
            @click="onCancel"
          />
          <AppButton
            variant="primary"
            size="md"
            :disabled="saving || !form.name.trim() || saveBlock !== null"
            :tooltip="saveBlock ?? undefined"
            :label="saving ? 'Saving…' : 'Save'"
            @click="onSave"
          />
        </template>
        <!-- New table: just Save/Create -->
        <template v-else>
          <AppButton
            variant="primary"
            size="md"
            :disabled="saving || !form.name.trim() || saveBlock !== null"
            :tooltip="saveBlock ?? undefined"
            :label="saving ? 'Saving…' : 'Create'"
            @click="onSave"
          />
        </template>
      </div>
    </div>

    <div v-if="loading" class="flex justify-center py-16">
      <LoadingSpinner />
    </div>

    <div v-else class="grid grid-cols-1 lg:grid-cols-[1fr_20rem] gap-6">
      <!-- ── Left column ─────────────────────────────────────────────────────── -->
      <div class="flex flex-col gap-4">

        <!-- ── VIEW MODE ──────────────────────────────────────────────────── -->
        <template v-if="!isNew && !editMode && table">
          <!-- Description -->
          <p v-if="table.description" class="text-body text-muted-foreground italic">{{ table.description }}</p>

          <!-- A culture reads as its patterns and its parts (#1449, frame 12). -->
          <CultureEditor
            v-if="isCulture"
            v-model:patterns="culturePatterns"
            v-model:entries="form.entries"
            :culture-id="table.id"
            :culture-name="table.name"
            readonly
          />

          <!-- Entry list (read-only) -->
          <div v-else class="space-y-2">
            <div class="flex items-center justify-between">
              <h3 class="text-heading-sm font-bold text-foreground">Entries ({{ table.entries.length }})</h3>
              <span class="text-label text-muted-foreground">{{ table.dice ?? "weighted" }}</span>
            </div>

            <RollTableEntryList
              :entries="table.entries"
              :weighted="table.dice === null"
              :name-of="nameOf"
              :pictures="pictures"
            />
          </div>

          <p v-if="table.players_can_roll" class="text-caption text-muted-foreground" data-testid="roll-table-shared">{{ isCulture ? "Players can build names from this." : "Players can roll this." }}</p>

          <!-- Tags -->
          <div v-if="table.tags.length" class="flex flex-wrap gap-1">
            <span
              v-for="tag in table.tags"
              :key="tag"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >{{ tag }}</span>
          </div>

          <!-- Placed In -->
          <div class="space-y-1.5">
            <h3 class="text-heading-sm font-bold text-foreground">Placed In</h3>
            <EntityPlacements kind="roll_table" :entity-id="table.id" />
          </div>

          <!-- Questions sent from this table (#1212), open and closed, answers coming in live. -->
          <TableQuestionsList :roll-table-id="table.id" title="Sent to the table" />
        </template>

        <!-- ── EDIT MODE ───────────────────────────────────────────────── -->
        <template v-else>
          <div class="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3">
            <div class="space-y-1.5">
              <label class="text-eyebrow font-semibold text-muted-foreground">Name</label>
              <AppInput
                v-model="form.name"
                required
                size="heading"
                tone="card"
                placeholder="Forest Road: Daytime"
              />
            </div>
            <div class="flex items-start gap-3">
              <!-- What a table is is fixed when it is made: an ordinary table's entries have no slot or concept to become parts with. -->
              <div v-if="isNew" class="space-y-1.5">
                <span class="block text-eyebrow font-semibold text-muted-foreground">Kind</span>
                <SegmentedControl v-model="kind" :options="KINDS" size="md" aria-label="Kind" />
              </div>
              <div v-if="!isCulture" class="space-y-1.5">
                <span class="block text-eyebrow font-semibold text-muted-foreground">Rolled as</span>
                <SegmentedControl v-model="rolledAs" :options="ROLLED_AS" size="md" aria-label="Rolled as" />
              </div>
              <div v-if="form.dice !== null" class="w-24 space-y-1.5">
                <label class="text-eyebrow font-semibold text-muted-foreground">Die</label>
                <AppSelect v-model="form.dice" size="body" block @change="onDieChange">
                  <option v-for="d in ROLL_TABLE_DICE" :key="d" :value="d">{{ d }}</option>
                </AppSelect>
              </div>
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="text-eyebrow font-semibold text-muted-foreground">Description</label>
            <textarea
              v-model="form.description"
              rows="2"
              placeholder="When + where to use this table"
              class="w-full bg-card border border-border rounded-md px-3 py-2 text-body text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-y"
            />
          </div>

          <!-- Entries -->
          <CultureEditor
            v-if="isCulture"
            v-model:patterns="culturePatterns"
            v-model:entries="form.entries"
            :culture-id="id"
            :culture-name="form.name"
          />
          <div v-else class="space-y-2">
            <div class="flex items-center justify-between">
              <h2 class="text-heading-sm font-bold text-foreground">Entries ({{ form.entries.length }})</h2>
              <AppButton
                variant="subtle"
                size="sm"
                :icon="IconAdd"
                label="Add row"
                @click="addEntry"
              />
            </div>

            <p v-if="rangeError" class="text-caption text-destructive italic">{{ rangeError }}</p>

            <div v-if="!form.entries.length" class="rounded-md border border-dashed border-border px-4 py-8 text-center text-body text-muted-foreground italic">
              No entries yet. Add some rows then {{ form.dice === null ? "give each a weight" : "assign roll ranges" }}.
            </div>

            <div v-else class="flex flex-col gap-2">
              <RollTableEntryRow
                v-for="(entry, idx) in form.entries"
                :key="entry.id"
                v-model="form.entries[idx]"
                :die-max="dieMax"
                :weighted="form.dice === null"
                :tables="tableContext"
                :encounter-options="encounterOptions"
                :picture="pictureFor(entry)"
                @remove="removeEntry(idx)"
              />
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="text-eyebrow font-semibold text-muted-foreground">Tags</label>
            <TagInput v-model="form.tags" />
          </div>

          <CampaignScopeField v-model="form.campaign_id" />

          <p v-if="form.campaign_id === null" class="text-caption text-muted-foreground" data-testid="roll-table-share-general">
            To share this table with players, copy it into a campaign. A General table can't be shared.
          </p>
          <div v-else class="space-y-1">
            <AppCheckbox v-model="form.players_can_roll" :label="shareLabel" data-testid="roll-table-share" />
            <p class="text-caption text-muted-foreground">{{ shareHint }}</p>
            <p v-if="form.players_can_roll && unshared.length > 0" role="status" class="text-caption text-ink-caution" data-testid="roll-table-unshared">
              Players can't roll {{ unshared.join(", ") }}, so they will see "(ask your DM)" there. Name only shared tables of this campaign to avoid that.
            </p>
          </div>
        </template>

        <DmNoteBox v-if="table && !isNew" :key="table.id" type="roll_table" :id="table.id" :label="table.name" />
      </div>

      <!-- ── Right: roll panel ────────────────────────────────────────────── -->
      <div class="self-start">
        <div class="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
          <!-- A culture is built from, never rolled: one button opens the Familiar's Name card with it picked. -->
          <template v-if="isCulture">
            <h3 class="text-heading-sm font-bold text-foreground">Build names</h3>
            <AppButton
              v-if="canRoll"
              variant="primary"
              size="md"
              block
              :icon="IconDiceRoll"
              label="Build names"
              :disabled="isNew"
              :tooltip="isNew ? 'Save the culture first.' : undefined"
              data-testid="build-names"
              @click="ask.openNames(id)"
            />
          </template>
          <template v-else>
            <h3 class="text-heading-sm font-bold text-foreground">{{ form.dice === null ? "Roll" : `Roll ${form.dice}` }}</h3>
            <AppButton
              variant="primary"
              size="md"
              :disabled="!rollableEntries.length || rangeError !== null || resolverLoading"
              :tooltip="rangeError ?? undefined"
              :icon="IconDiceRoll"
              label="Roll"
              @click="onRoll"
            />
            <!-- #1449: every saved table has a card in the Familiar. -->
            <AppButton
              v-if="!isNew && canRoll"
              variant="outline"
              size="md"
              block
              label="Roll in the Familiar"
              @click="ask.openTable(id)"
            />
          </template>

          <!-- Shared with the dashboard's roll-table widget (#764). -->
          <RollTableResult v-if="lastRoll" :result="lastRoll" />

          <p v-if="isCulture" class="text-caption-sm text-muted-foreground italic">
            {{ CULTURE_ROLL_REASON }} · {{ form.entries.length }} {{ form.entries.length === 1 ? "part" : "parts" }}
          </p>
          <p v-else class="text-caption-sm text-muted-foreground italic">
            <template v-if="form.dice === null">Total weight {{ totalWeight(rollableEntries) }} · {{ rollableEntries.length }} {{ rollableEntries.length === 1 ? "entry" : "entries" }} · no die</template>
            <template v-else>{{ rollableEntries.length }} entries · die range 1–{{ dieMax }}</template>
          </p>
        </div>
      </div>
    </div>
  </div>

  <!-- Copy-to-campaign (#598, wave 2) — see useCopyEntityToCampaign's
       docstring for the Post-Mutation Navigation rationale. roll_tables
       carries no enforce_quota trigger, so there is no paywall to wire here. -->
  <CopyToCampaignDialog
    v-if="table"
    :open="copyOpen"
    table="roll_tables"
    :ids="copyIds"
    label="roll table"
    @close="copyOpen = false"
    @copied="onCopied"
  />
  <SendTableQuestionDialog v-if="table" :table="table" :open="askOpen" @close="askOpen = false" />
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { IconAdd, IconCopy, IconDiceRoll, IconEdit, IconSend } from '@/lib/icons';
import { useConfirm } from "@/composables/useConfirm";
import { useCopyEntityToCampaign } from "@/composables/campaign/useCopyEntityToCampaign";
import { useCampaignStore } from "@/stores/campaign";
import {
  useRollTable,
  useCreateRollTable,
  useUpdateRollTable,
  useDeleteRollTable,
} from "@/composables/dungeon-features/useRollTables";
import { useEncounters } from "@/composables/encounters/useEncounters";
import {
  ROLL_TABLE_DICE,
  validateEntryRanges,
  type RollTableDie,
  type RollTableEntry,
  type RollTableForm,
} from "@/types/rollTable.types";
import { useTableResolver } from "@/composables/dungeon-features/useTableResolver";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { isLibraryId, shadowByName } from "@/lib/dungeon-features/library";
import { plainLabel, referencesTables, tableRefsOf } from "@/lib/rollTables/refs";
import type { TableRefContext } from "@/lib/rollTables/tableField";
import { rollOnTable, type RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import RollTableResult from "@/components/dungeon-features/RollTableResult.vue";
import { sidesOf, TABLE_SELF_REFUSAL } from "@/lib/rollTables/engine";
import { rolledAsRanges, rolledAsWeights, totalWeight, validateWeights } from "@/lib/rollTables/weights";
import { useCanOpenFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useAskUiStore } from "@/stores/ui/ask";
import { markEdited } from "@/ai/provenance";
import { deepEqual } from "@/lib/utils";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import RollTableEntryList from "@/components/dungeon-features/RollTableEntryList.vue";
import RollTableEntryRow from "@/components/dungeon-features/RollTableEntryRow.vue";
import CultureEditor from "@/components/dungeon-features/CultureEditor.vue";
import {
  DEFAULT_CULTURE_PATTERNS,
  withoutCultures,
  cultureProblem,
  tidyParts,
} from "@/lib/dungeon-features/cultureEditor";
import { useEntryPictures } from "@/composables/tableQuestions/useEntryPictures";
import { entryRefKey } from "@/lib/tableQuestions/options";
import TagInput from "@/components/common/controls/TagInput.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { unsharedTableNames } from "@/lib/rollTables/sharing";
import LibraryRollTableSheet from "@/components/dungeon-features/LibraryRollTableSheet.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import EntityPlacements from "@/components/locations/place/EntityPlacements.vue";
import CampaignScopeField from "@/components/common/entity/CampaignScopeField.vue";
import CopyToCampaignDialog from "@/components/common/overlays/CopyToCampaignDialog.vue";
import SendTableQuestionDialog from "@/components/tableQuestions/SendTableQuestionDialog.vue";
import TableQuestionsList from "@/components/tableQuestions/TableQuestionsList.vue";

const ask     = useAskUiStore();
const canRoll = useCanOpenFamiliar();
const route   = useRoute();
const router  = useRouter();
const { confirm } = useConfirm();

// A route-only page: /roll-tables/new or /roll-tables/:id. A library id is a
// slug, never a uuid: it opens the read-only sheet, and the own-table read below
// gets no id for it (the query stays disabled).
const routeId   = computed(() => (route.params.id as string | undefined) ?? "");
const isNew     = computed(() => route.name === "roll-table-new");
const libraryId = computed(() => (isLibraryId(routeId.value) ? routeId.value : ""));
const id        = computed(() => (libraryId.value ? "" : routeId.value));

// View vs edit mode — existing tables start in view mode.
const editMode = ref(isNew.value);
watch(isNew, (n) => { if (n) editMode.value = true; });
// When a different table is opened (the route's id changes), reset to view mode.
watch(routeId, () => { editMode.value = false; });

// Detail query — disabled when creating
const tableQuery = useRollTable(id);
const table      = computed(() => tableQuery.data.value ?? null);
const loading    = computed(() => !isNew.value && tableQuery.isLoading.value);

// ── Form state ─────────────────────────────────────────────────────────────
// A new table defaults to the active campaign rather than "every campaign"
// (#596) — global stays available via CampaignScopeField below, it just has
// to be chosen rather than falling out by default. No active campaign is a
// genuine "nothing to scope to yet" case.
const { activeCampaignId } = storeToRefs(useCampaignStore());
const form = ref<RollTableForm>({
  campaign_id: activeCampaignId.value ?? null,
  name: "",
  description: null,
  dice: "1d8" as RollTableDie,
  entries: [],
  tags: [],
  ai_provenance: null,
  name_patterns: null,
  players_can_roll: false,
});

// Hydrate from server when the row loads (existing table view), and on Cancel
function hydrate() {
  const t = table.value;
  if (!t) return;
  form.value = {
    campaign_id: t.campaign_id,
    name:        t.name,
    description: t.description,
    dice:        t.dice,
    entries:     t.entries.map((e) => ({ ...e })),
    tags:        [...t.tags],
    ai_provenance: t.ai_provenance ?? null,
    name_patterns: t.name_patterns ? [...t.name_patterns] : null,
    players_can_roll: t.players_can_roll,
  };
}
watch(table, hydrate, { immediate: true });
function onCancel() {
  hydrate();
  editMode.value = false;
}

// ── Name culture (#1449) ──────────────────────────────────────────────────
// A table with `name_patterns` is a culture: its entries are parts (text, slot, concept), edited as
// two columns. It has no die, no ranges and no links, because none of them mean anything for a part.
const isCulture = computed(() => form.value.name_patterns != null);

// ── Sharing with players ──────────────────────────────────────────────────
const shareLabel = computed(() => (isCulture.value ? "Players can build names from this" : "Players can roll this"));
const shareHint = computed(() =>
  isCulture.value
    ? "It appears in the Name card of your players' Familiar."
    : "It appears under Roll a table in your players' Familiar. Your notes and entry links stay with you.",
);
const culturePatterns = computed({
  get: () => form.value.name_patterns ?? [],
  set: (v: string[]) => { form.value.name_patterns = v; },
});
const heading = computed(() => {
  if (isNew.value) return isCulture.value ? "New Name Culture" : "New Roll Table";
  const name = table.value?.name || form.value.name;
  return name ? (isCulture.value ? `${name} · name parts` : name) : "Loading…";
});
const CULTURE_ROLL_REASON = "A culture's parts are not rolled one by one: names are built from it in the Familiar's Name card.";

const KINDS: { value: "table" | "culture"; label: string }[] = [
  { value: "table", label: "Rolled table" },
  { value: "culture", label: "Name culture" },
];
// What a new table was before it became a culture, so pressing back loses nothing typed.
let stashed: { dice: RollTableDie | null; entries: RollTableEntry[] } | null = null;
const kind = computed({
  get: () => (isCulture.value ? "culture" : "table"),
  set: (k: "table" | "culture") => {
    if (k === "culture" && !isCulture.value) {
      stashed = { dice: form.value.dice, entries: form.value.entries };
      form.value.name_patterns = [...DEFAULT_CULTURE_PATTERNS];
      form.value.dice = null;
      form.value.entries = [];
    } else if (k === "table" && isCulture.value) {
      form.value.name_patterns = null;
      form.value.dice = stashed?.dice ?? "1d8";
      form.value.entries = stashed?.entries ?? [];
    }
  },
});

// ── Encounter picker options ───────────────────────────────────────────────
const { data: encounters } = useEncounters();
const encounterOptions = computed(() =>
  (encounters.value ?? []).map((e) => ({ id: e.id, name: e.name })),
);

// ── Die / entries ──────────────────────────────────────────────────────────
// A weighted table's "die" is its total weight.
const dieMax = computed(() => sidesOf(form.value));

const ROLLED_AS: { value: "ranges" | "weights"; label: string }[] = [
  { value: "ranges", label: "Die ranges" },
  { value: "weights", label: "Weights" },
];
/** Switching keeps every entry: a range's width becomes its weight, and back. */
const rolledAs = computed({
  get: () => (form.value.dice === null ? "weights" : "ranges"),
  set: (as: "ranges" | "weights") => {
    if (as === "weights") {
      form.value.entries = rolledAsWeights(form.value.entries);
      form.value.dice = null;
    } else if (!form.value.entries.length) {
      form.value.dice = "1d8";
    } else {
      const ranged = rolledAsRanges(form.value.entries);
      form.value.dice = ranged.dice;
      form.value.entries = ranged.entries.map((e) => {
        const next = { ...e };
        delete next.weight;
        return next;
      });
    }
  },
});

// Entries used for the roll panel: use saved table data in view mode (more reliable than form).
const rollableEntries = computed(() =>
  (!isNew.value && !editMode.value && table.value) ? table.value.entries : form.value.entries,
);

// ── Tables named inside entries (#1449) ────────────────────────────────────
// Read only once something on screen needs them: a label that names a table, or
// an open editor whose "@" offers them.
const resolver = useTableResolver(
  () => editMode.value || referencesTables(rollableEntries.value),
);
const { resolve, isLoading: resolverLoading } = resolver;
const unshared = computed(() =>
  unsharedTableNames(form.value.entries, resolver.tables.value.flatMap((t) => ("players_can_roll" in t ? [t] : [])), isNew.value ? null : id.value),
);
const { labelFor } = useSourceTitles();
function nameOf(tableId: string): string | null {
  // The open table goes by the name being typed.
  if (tableId === id.value) return form.value.name;
  return resolver.nameOf(tableId) ?? (resolverLoading.value ? "…" : null);
}
const tableContext = computed<TableRefContext>(() => {
  const all = withoutCultures(resolver.tables.value);
  const offered = shadowByName(all.filter((t) => isLibraryId(t.id)), all.filter((t) => !isLibraryId(t.id)));
  return {
    options: offered.map((t) => ({ id: t.id, name: t.name, book: "source" in t ? labelFor(t.source) : null })),
    nameOf,
    selfId: id.value,
  };
});

const rangeError = computed(() => {
  // A culture has no die and no ranges; its parts have their own rule (`saveBlock`).
  if (isCulture.value) return null;
  // Messages quote the label, so tokens are read out as names.
  const entries = form.value.entries.map((e) => ({ ...e, label: plainLabel(e.label, nameOf) }));
  return form.value.dice === null ? validateWeights(entries) : validateEntryRanges(entries, form.value.dice);
});
const saveBlock = computed(() => {
  if (isCulture.value) return cultureProblem(culturePatterns.value, form.value.entries);
  if (rangeError.value) return rangeError.value;
  return form.value.entries.some((e) => tableRefsOf(e.label).includes(id.value)) ? TABLE_SELF_REFUSAL : null;
});

// ── Entry pictures ─────────────────────────────────────────────────────────
// One lookup for whatever the rows on screen name (saved entries in view mode,
// the form's in edit mode).
const shownEntries = computed(() => (editMode.value || isNew.value ? form.value.entries : table.value?.entries ?? []));
const entryRefs = computed(() =>
  shownEntries.value.flatMap((e) => (e.ref ? [e.ref] : [])),
);
const pictures = useEntryPictures(entryRefs, { npcs: true });
function pictureFor(entry: RollTableEntry) {
  return entry.ref ? pictures.value.get(entryRefKey(entry.ref)) ?? null : null;
}

function addEntry() {
  if (form.value.dice === null) {
    form.value.entries.push({ id: crypto.randomUUID(), min: 1, max: 1, weight: 1, label: "", encounter_id: null, notes: null });
    return;
  }
  const lastMax = form.value.entries.reduce((max, e) => Math.max(max, e.max), 0);
  const start   = Math.min(dieMax.value, lastMax + 1);
  const e: RollTableEntry = {
    id: crypto.randomUUID(),
    min: start,
    max: start,
    label: "",
    encounter_id: null,
    notes: null,
  };
  form.value.entries.push(e);
}

function removeEntry(idx: number) {
  form.value.entries.splice(idx, 1);
}

function onDieChange() {
  const max = dieMax.value;
  for (const e of form.value.entries) {
    e.min = Math.min(e.min, max);
    e.max = Math.min(e.max, max);
    if (e.max < e.min) e.max = e.min;
  }
  form.value.entries.sort((a, b) => a.min - b.min);
  for (let i = 1; i < form.value.entries.length; i++) {
    const prev = form.value.entries[i - 1];
    const curr = form.value.entries[i];
    if (curr.min <= prev.max) {
      curr.min = Math.min(prev.max + 1, max);
      curr.max = Math.max(curr.min, Math.min(curr.max, max));
    }
  }
  form.value.entries = form.value.entries.filter(e => e.min <= max);
}

// ── Roll panel ─────────────────────────────────────────────────────────────
const lastRoll = ref<RollTableRollResult | null>(null);
function onRoll() {
  const entries = rollableEntries.value;
  lastRoll.value = rollOnTable({
    id: id.value,
    user_id: "",
    campaign_id: form.value.campaign_id,
    name: form.value.name,
    description: form.value.description,
    dice: form.value.dice,
    entries,
    tags: form.value.tags,
    notes: table.value?.notes ?? null,
    players_can_roll: form.value.players_can_roll,
    created_at: "",
    updated_at: "",
  }, resolve);
}

// ── Save / Delete ──────────────────────────────────────────────────────────
const { mutateAsync: createTable } = useCreateRollTable();
const { mutateAsync: updateTable } = useUpdateRollTable();
const { mutateAsync: removeTable } = useDeleteRollTable();
const saving     = ref(false);
const isDeleting = ref(false);

function navigateBack() {
  router.push("/roll-tables");
}

async function onSave() {
  if (!form.value.name.trim() || saveBlock.value) return;
  saving.value = true;
  try {
    if (isCulture.value) form.value.entries = tidyParts(form.value.entries);
    if (form.value.campaign_id === null) form.value.players_can_roll = false;
    if (isNew.value) {
      await createTable({ ...form.value, notes: null });
    } else {
      // Material edit detection (#606): tags and the campaign scope are
      // excluded per the "moves/tags" carve-outs.
      const t = table.value;
      const contentChanged = !!t && (
        form.value.name !== t.name ||
        !deepEqual(form.value.description, t.description) ||
        form.value.dice !== t.dice ||
        !deepEqual(form.value.name_patterns, t.name_patterns ?? null) ||
        !deepEqual(form.value.entries, t.entries)
      );
      if (contentChanged) form.value.ai_provenance = markEdited(form.value.ai_provenance);
      await updateTable({ id: id.value, update: { ...form.value } });
    }
    editMode.value = false;
    if (isNew.value) navigateBack();
  } finally {
    saving.value = false;
  }
}

async function onDelete() {
  if (!await confirm(`Delete "${form.value.name}"? This cannot be undone.`)) return;
  isDeleting.value = true;
  try {
    navigateBack();
    await removeTable(id.value);
  } finally {
    isDeleting.value = false;
  }
}

// ── Copy to campaign (#598) ─────────────────────────────────────────────────

// ── Send to the table (#1212) ───────────────────────────────────────────────

const askOpen = ref(false);

const { copyOpen, copyIds, openCopy, onCopied } = useCopyEntityToCampaign({
  entity: () => table.value,
  noun: "roll table",
});
</script>
