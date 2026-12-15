<template>
  <div>
    <!-- Action bar -->
    <div class="flex items-center justify-between gap-2 mb-4">
      <h2 class="text-heading font-bold text-foreground">
        {{ isNew ? "New Roll Table" : table?.name || form.name || "Loading…" }}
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
            v-if="table && activeCampaignId"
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
            @click="editMode = false"
          />
          <AppButton
            variant="primary"
            size="md"
            :disabled="saving || !form.name.trim() || rangeError !== null"
            :tooltip="rangeError ?? undefined"
            :label="saving ? 'Saving…' : 'Save'"
            @click="onSave"
          />
        </template>
        <!-- New table: just Save/Create -->
        <template v-else>
          <AppButton
            variant="primary"
            size="md"
            :disabled="saving || !form.name.trim() || rangeError !== null"
            :tooltip="rangeError ?? undefined"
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

          <!-- Entry list (read-only) -->
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <h3 class="text-heading-sm font-bold text-foreground">Entries ({{ table.entries.length }})</h3>
              <span class="text-label text-muted-foreground">{{ table.dice ?? "weighted" }}</span>
            </div>

            <div v-if="!table.entries.length" class="rounded-md border border-dashed border-border px-4 py-8 text-center text-body text-muted-foreground italic">
              No entries yet.
            </div>

            <div v-else class="flex flex-col gap-1.5">
              <div
                v-for="entry in table.entries"
                :key="entry.id"
                class="flex items-start gap-3 rounded-md border border-border bg-card px-3 py-2"
              >
                <!-- Range badge -->
                <span class="shrink-0 text-label-lg font-bold text-primary/80 bg-primary/10 rounded px-2 py-0.5 min-w-12 text-center">
                  {{ entry.min === entry.max ? entry.min : `${entry.min}–${entry.max}` }}
                </span>
                <!-- FocalImage fills its parent, so the parent sets the size. -->
                <div v-if="pictureFor(entry)?.image_url" class="size-10 shrink-0 overflow-hidden rounded-md">
                  <FocalImage
                    :src="pictureFor(entry)?.image_url"
                    :alt="pictureFor(entry)?.name"
                    format="square"
                    :focal-point="pictureFor(entry)?.focal"
                    record
                  />
                </div>
                <div class="flex-1 min-w-0 flex flex-col gap-1">
                  <span class="text-body text-foreground">{{ entry.label || '—' }}</span>
                  <p v-if="entry.blurb" class="text-caption text-muted-foreground">{{ entry.blurb }}</p>
                  <AppButton
                    v-if="entry.encounter_id"
                    variant="link"
                    size="inline"
                    label="Open encounter →"
                    class="self-start"
                    :to="`/encounters/${entry.encounter_id}`"
                  />
                  <p v-if="entry.notes" class="text-caption text-muted-foreground italic">{{ entry.notes }}</p>
                </div>
              </div>
            </div>
          </div>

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
          <div class="grid grid-cols-1 md:grid-cols-[1fr_8.75rem] gap-3">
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
            <div class="space-y-1.5">
              <label class="text-eyebrow font-semibold text-muted-foreground">Die</label>
              <AppSelect v-model="form.dice" size="body" block @change="onDieChange">
                <option v-for="d in ROLL_TABLE_DICE" :key="d" :value="d">{{ d }}</option>
              </AppSelect>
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
          <div class="space-y-2">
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
              No entries yet. Add some rows then assign roll ranges.
            </div>

            <div v-else class="flex flex-col gap-2">
              <RollTableEntryRow
                v-for="(entry, idx) in form.entries"
                :key="entry.id"
                v-model="form.entries[idx]"
                :die-max="dieMax"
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
        </template>

        <DmNoteBox v-if="table && !isNew" :key="table.id" type="roll_table" :id="table.id" :label="table.name" />
      </div>

      <!-- ── Right: roll panel ────────────────────────────────────────────── -->
      <div class="self-start">
        <div class="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
          <h3 class="text-heading-sm font-bold text-foreground">Roll {{ form.dice ?? "weighted" }}</h3>
          <AppButton
            variant="primary"
            size="md"
            :disabled="!rollableEntries.length || rangeError !== null || resolverLoading"
            :tooltip="rangeError ?? undefined"
            :icon="IconDiceRoll"
            label="Roll"
            @click="onRoll"
          />

          <!-- Shared with the dashboard's roll-table widget (#764). -->
          <RollTableResult v-if="lastRoll" :result="lastRoll" />

          <p class="text-caption-sm text-muted-foreground italic">
            {{ rollableEntries.length }} entries · die range 1–{{ dieMax }}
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
import { referencesTables } from "@/lib/rollTables/refs";
import { rollOnTable, type RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import RollTableResult from "@/components/dungeon-features/RollTableResult.vue";
import { sidesOf } from "@/lib/rollTables/engine";
import { validateWeights } from "@/lib/rollTables/weights";
import { markEdited } from "@/ai/provenance";
import { deepEqual } from "@/lib/utils";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import RollTableEntryRow from "@/components/dungeon-features/RollTableEntryRow.vue";
import { useEntryPictures } from "@/composables/tableQuestions/useEntryPictures";
import { entryRefKey } from "@/lib/tableQuestions/options";
import TagInput from "@/components/common/controls/TagInput.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import EntityPlacements from "@/components/locations/place/EntityPlacements.vue";
import CampaignScopeField from "@/components/common/entity/CampaignScopeField.vue";
import CopyToCampaignDialog from "@/components/common/overlays/CopyToCampaignDialog.vue";
import SendTableQuestionDialog from "@/components/tableQuestions/SendTableQuestionDialog.vue";
import TableQuestionsList from "@/components/tableQuestions/TableQuestionsList.vue";

const props = defineProps<{
  /** ID of an existing table to edit. Omit for new-table mode. */
  inlineId?: string;
  /** True when creating a new table inline. */
  inlineNew?: boolean;
}>();
const emit = defineEmits<{ done: [] }>();

const route   = useRoute();
const router  = useRouter();
const { confirm } = useConfirm();

// Support both inline (prop-driven) and standalone (route-driven) modes.
const id    = computed(() =>
  props.inlineId ?? (route.params.id as string | undefined) ?? "",
);
const isNew = computed(() =>
  props.inlineNew ?? route.name === "roll-table-new",
);

// View vs edit mode — existing tables start in view mode.
const editMode = ref(isNew.value);
watch(isNew, (n) => { if (n) editMode.value = true; });
// When a different table is opened inline, reset to view mode.
watch(() => props.inlineId, () => { editMode.value = false; });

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
});

// Hydrate from server when the row loads (existing table view)
watch(table, (t) => {
  if (!t) return;
  form.value = {
    campaign_id: t.campaign_id,
    name:        t.name,
    description: t.description,
    dice:        t.dice,
    entries:     t.entries.map((e) => ({ ...e })),
    tags:        [...t.tags],
    ai_provenance: t.ai_provenance ?? null,
  };
}, { immediate: true });

// ── Encounter picker options ───────────────────────────────────────────────
const { data: encounters } = useEncounters();
const encounterOptions = computed(() =>
  (encounters.value ?? []).map((e) => ({ id: e.id, name: e.name })),
);

// ── Die / entries ──────────────────────────────────────────────────────────
// A weighted table's "die" is its total weight.
const dieMax     = computed(() => sidesOf(form.value));
const rangeError = computed(() =>
  form.value.dice === null ? validateWeights(form.value.entries) : validateEntryRanges(form.value.entries, form.value.dice),
);

// Entries used for the roll panel: use saved table data in view mode (more reliable than form).
const rollableEntries = computed(() =>
  (!isNew.value && !editMode.value && table.value) ? table.value.entries : form.value.entries,
);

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
const { resolve, isLoading: resolverLoading } = useTableResolver(() => referencesTables(rollableEntries.value));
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

const isInline = computed(() => props.inlineId !== undefined || props.inlineNew === true);

function navigateBack() {
  if (isInline.value) {
    emit("done");
  } else {
    router.push("/dungeon-craft?tab=roll-tables");
  }
}

async function onSave() {
  if (!form.value.name.trim() || rangeError.value) return;
  saving.value = true;
  try {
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
