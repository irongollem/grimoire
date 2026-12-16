<template>
  <LookupShell
    :kind-line="kindLine"
    :title="table?.name ?? subject.name ?? LOOKUP_KIND_LABELS.roll_table"
    :to="lookupPageRoute(subject)"
    :loading="!table && isPending && !error"
    :missing="table ? null : error ? 'This table could not be loaded.' : 'This table could not be found.'"
    @back="emit('back')"
    @navigate="emit('navigate')"
  >
    <template v-if="table">
      <p v-if="table.entries.length === 0" class="text-body italic text-muted-foreground">This table has no entries to roll on yet.</p>
      <template v-else>
        <RollTableResult v-if="result" :result="result" />
        <AppButton variant="primary" size="sm" :label="table.dice ? `Roll ${table.dice}` : 'Roll'" :disabled="resolverLoading" class="self-start" @click="roll" />
      </template>
    </template>
  </LookupShell>
</template>

<script setup lang="ts">
/** A roll table found by name: picking it rolls it once, and the button rolls again (#1437). */
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import RollTableResult from "@/components/dungeon-features/RollTableResult.vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import { useLibraryRollTable, useRollTable } from "@/composables/dungeon-features/useRollTables";
import { isLibraryId } from "@/lib/dungeon-features/library";
import { useTableResolver } from "@/composables/dungeon-features/useTableResolver";
import { referencesTables } from "@/lib/rollTables/refs";
import { rollOnTable, type RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import { LOOKUP_KIND_LABELS, lookupPageRoute, type LookupSubject } from "@/lib/search/lookupSubject";
import type { LibraryRollTable, RollTable } from "@/types/rollTable.types";

const { subject } = defineProps<{ subject: Extract<LookupSubject, { id: string }> }>();
const emit = defineEmits<{ back: []; navigate: [] }>();

const library = computed(() => isLibraryId(subject.id));
const own = useRollTable(computed(() => (library.value ? "" : subject.id)));
const lib = useLibraryRollTable(computed(() => (library.value ? subject.id : null)));
const active = computed(() => (library.value ? lib : own));
const table = computed<RollTable | LibraryRollTable | null>(() => active.value.data.value ?? null);
const isPending = computed(() => active.value.isPending.value);
const error = computed(() => active.value.error.value);

const kindLine = computed(() => [LOOKUP_KIND_LABELS.roll_table, table.value?.dice].filter(Boolean).join(" · "));

// A table inside an entry (#1449) is rolled too; the other tables are read only when this one names one.
const { resolve, isLoading: resolverLoading } = useTableResolver(() => !!table.value && referencesTables(table.value.entries));

const result = ref<RollTableRollResult | null>(null);
function roll() {
  const t = table.value;
  if (!t) return;
  result.value = rollOnTable(t, resolve);
}
// Rolls once when the table (and any table it names) arrives; the keyed shell remounts this for the next subject.
watch(
  [table, resolverLoading],
  ([t, loading]) => { if (t && !loading && result.value === null && t.entries.length > 0) roll(); },
  { immediate: true },
);
</script>
