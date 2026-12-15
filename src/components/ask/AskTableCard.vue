<template>
  <div class="flex flex-col gap-1.5">
    <section class="flex flex-col gap-2.5 border border-border bg-card px-3 py-2.5" :aria-label="heading" data-testid="ask-table-card">
      <div class="flex items-baseline justify-between gap-2">
        <h3 class="min-w-0 text-label-lg font-semibold text-gold-500">{{ heading }}</h3>
        <span v-if="item.dice !== null && latest.rolled !== null" class="shrink-0 text-caption tabular-nums text-muted-foreground" data-testid="ask-table-rolled">{{ item.dice }}: {{ latest.rolled }}</span>
      </div>

      <template v-if="latest.entry">
        <p class="whitespace-pre-line text-heading-sm text-foreground" data-testid="ask-table-result">{{ latest.text }}</p>
        <div v-if="picture?.image_url" class="aspect-square w-24 overflow-hidden rounded-md bg-muted">
          <FocalImage :src="picture.image_url" :alt="picture.name" format="square" :focal-point="picture.focal" />
        </div>
        <RollTrace :root="latest.root" />
        <p v-if="latest.entry.notes" class="text-caption italic text-muted-foreground">{{ latest.entry.notes }}</p>
        <div v-if="latest.entry.encounter_id || refLink" class="flex flex-wrap gap-x-3 gap-y-1">
          <AppButton v-if="latest.entry.encounter_id" variant="link" size="inline" label="Open encounter →" :to="`/encounters/${latest.entry.encounter_id}`" />
          <AppButton v-if="refLink" variant="link" size="inline" :label="`Open ${refLink.name} →`" :to="refLink.to" data-testid="ask-table-ref" />
        </div>
      </template>
      <p v-else class="text-caption italic text-muted-foreground" data-testid="ask-table-uncovered">
        No entry covers this result<template v-if="latest.rolled !== null"> ({{ latest.rolled }})</template>.
      </p>

      <p v-if="deleted" class="text-caption text-muted-foreground" data-testid="ask-table-deleted">This table is no longer in this campaign.</p>
      <div class="flex flex-wrap items-center gap-2">
        <AppButton variant="primary" size="sm" :icon="IconDice" label="Roll again" :disabled="!table" data-testid="ask-table-again" @click="rollAgain" />
        <AppButton v-if="latest.entry" variant="outline" size="sm" :label="copied ? 'Copied' : 'Copy'" data-testid="ask-table-copy" @click="copy" />
        <!-- A question carries the DM's own entries to the players; a book's table is copied into the campaign first. -->
        <AppButton v-if="ownTable" variant="outline" size="sm" label="Ask the table" data-testid="ask-table-send" @click="sending = true" />
      </div>
    </section>

    <p v-if="earlier" class="text-caption text-muted-foreground" data-testid="ask-table-earlier">Earlier: {{ earlier }}</p>

    <SendTableQuestionDialog v-if="ownTable && sendMounted" :table="ownTable" :open="sending" @close="sending = false" />
  </div>
</template>

<script setup lang="ts">
/**
 * One rolled table in the thread (#1449, design frame 07): the newest result with its trace, note and links, and the
 * earlier ones under it. Free: no model, no credits. The table is read live, so a roll follows an edit and a deleted
 * table says so while the card keeps what was rolled.
 */
import { computed, defineAsyncComponent, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import RollTrace from "@/components/dungeon-features/RollTrace.vue";
import { askRecordRoute } from "@/composables/ask/askRecordRoute";
import type { AskItem } from "@/composables/ask/askItems";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useEntryPictures } from "@/composables/tableQuestions/useEntryPictures";
import { useLazyMount } from "@/composables/useLazyMount";
import { useToast } from "@/composables/useToast";
import { isLibraryId } from "@/lib/dungeon-features/library";
import { IconDice } from "@/lib/icons";
import { entryIdOf } from "@/lib/itemRef";
import { rollOnTable, type RolledEntry, type RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import { entryRefKey } from "@/lib/tableQuestions/options";
import type { RollTable } from "@/types/rollTable.types";
import type { EntryRef } from "@/types/tableQuestion.types";

const SendTableQuestionDialog = defineAsyncComponent(() => import("@/components/tableQuestions/SendTableQuestionDialog.vue"));

const { item } = defineProps<{ item: Extract<AskItem, { kind: "table" }> }>();
const emit = defineEmits<{ rolled: [table: { name: string; dice: string | null }, roll: RollTableRollResult] }>();

const toast = useToast();
const tables = useFamiliarTables();

const latest = computed(() => item.rolls[0]);
const table = computed(() => tables.resolve(item.tableId));
const deleted = computed(() => tables.ready.value && table.value === null);
const ownTable = computed((): RollTable | null => {
  const found = table.value;
  return found !== null && !isLibraryId(found.id) ? (found as RollTable) : null;
});
const heading = computed(() => `Roll on ${table.value?.name ?? item.tableName}`);
const earlier = computed(() =>
  item.rolls
    .slice(1)
    .map((r) => (r.entry ? r.text : `no entry${r.rolled === null ? "" : ` (${r.rolled})`}`))
    .join(" · "),
);

/** A campaign entry may also name a creature, item or NPC (`RollTableEntry.ref`). */
const entryRef = computed((): EntryRef | null => {
  const entry: (RolledEntry & { ref?: EntryRef | null }) | null = latest.value.entry;
  return entry?.ref ?? null;
});
const pictures = useEntryPictures(() => (entryRef.value ? [entryRef.value] : []), { npcs: true });
const picture = computed(() => (entryRef.value ? (pictures.value.get(entryRefKey(entryRef.value)) ?? null) : null));
const refLink = computed(() => {
  const ref = entryRef.value;
  if (!ref || !picture.value) return null;
  const to = askRecordRoute({ type: ref.kind, id: ref.kind === "item" ? entryIdOf(ref.id) : ref.id });
  return to === null ? null : { name: picture.value.name, to };
});

function rollAgain() {
  const found = table.value;
  if (found) emit("rolled", found, rollOnTable(found, tables.resolve));
}

const copied = ref(false);
async function copy() {
  try {
    await navigator.clipboard.writeText(latest.value.text);
  } catch (cause) {
    toast.error(toast.fromError(cause));
    return;
  }
  copied.value = true;
  setTimeout(() => { copied.value = false; }, 2000);
}

const sending = ref(false);
const sendMounted = useLazyMount(sending);
</script>
