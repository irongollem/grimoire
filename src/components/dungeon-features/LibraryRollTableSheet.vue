<template>
  <div>
    <div class="flex items-center justify-between gap-2 mb-4">
      <h2 class="text-heading font-bold text-foreground">{{ table ? (table.name_patterns ? `${table.name} · name parts` : table.name) : "Roll Table" }}</h2>
      <div class="flex shrink-0 items-center gap-2">
        <!-- A library table rolls where it is (#1449); copying is for editing. -->
        <AppButton v-if="table && canRoll && table.name_patterns" variant="primary" size="sm" label="Build names" data-testid="build-names" @click="ask.openNames(table.id)" />
        <AppButton v-else-if="table && canRoll" variant="outline" size="sm" label="Roll in the Familiar" @click="ask.openTable(table.id)" />
        <AppButton variant="subtle" size="sm" label="Back" @click="emit('done')" />
      </div>
    </div>

    <div v-if="isLoading" class="flex justify-center py-16"><LoadingSpinner /></div>
    <p v-else-if="!table" class="text-body text-muted-foreground italic">This roll table could not be found.</p>
    <div v-else class="flex flex-col gap-4" :class="table.name_patterns ? 'max-w-5xl' : 'max-w-2xl'">
      <!-- Read-only library banner (same shape as MonsterDetail's) -->
      <LibraryReadOnlyBanner
        :source="table.source"
        message="Use it in your campaign to get your own editable copy."
        action-label="Use in campaign"
        busy-label="Copying…"
        :busy="using"
        :disabled="!activeCampaignId"
        disabled-reason="Pick a campaign first"
        @action="useInCampaign"
      />

      <p v-if="table.description" class="text-body text-muted-foreground italic">{{ table.description }}</p>

      <!-- A name culture reads as patterns and parts, not as a list of entries (#1449, frame 12). -->
      <CultureEditor
        v-if="table.name_patterns"
        :patterns="table.name_patterns"
        :entries="culturePartEntries"
        :culture-id="table.id"
        :culture-name="table.name"
        readonly
      />
      <div v-else class="space-y-2">
        <div class="flex items-center justify-between">
          <h3 class="text-heading-sm font-bold text-foreground">Entries ({{ table.entries.length }})</h3>
          <span class="text-label text-muted-foreground">{{ table.dice ?? "weighted" }}</span>
        </div>
        <RollTableEntryList :entries="table.entries" :weighted="table.dice === null" :name-of="nameOf" />
      </div>

      <div v-if="table.tags.length" class="flex flex-wrap gap-1">
        <span
          v-for="tag in table.tags"
          :key="tag"
          class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
        >{{ tag }}</span>
      </div>

      <div v-if="table.notes" class="rounded-lg border border-border bg-card p-4">
        <RichTextViewer :content="table.notes" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * A Grimoire-authored roll table, read only (#1060). Roll tables are copied on
 * use: "Use in campaign" inserts an own table in the active campaign and hands
 * it to the tab, which selects it, as creating one does.
 */
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useLibraryRollTable, useCopyLibraryRollTableToCampaign } from "@/composables/dungeon-features/useRollTables";
import { useCampaignStore } from "@/stores/campaign";
import { useToast } from "@/composables/useToast";
import AppButton from "@/components/common/controls/AppButton.vue";
import LibraryReadOnlyBanner from "@/components/common/entity/LibraryReadOnlyBanner.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import CultureEditor from "@/components/dungeon-features/CultureEditor.vue";
import RollTableEntryList from "@/components/dungeon-features/RollTableEntryList.vue";
import { useTableResolver } from "@/composables/dungeon-features/useTableResolver";
import type { RollTableEntry } from "@/types/rollTable.types";
import { referencesTables } from "@/lib/rollTables/refs";
import { useCanOpenFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useAskUiStore } from "@/stores/ui/ask";

const { tableId } = defineProps<{ tableId: string }>();
const emit = defineEmits<{ done: []; used: [id: string] }>();

const toast = useToast();
/** The Familiar needs an active campaign: without one a roll there would never land. */
const canRoll = useCanOpenFamiliar();
const { activeCampaignId } = storeToRefs(useCampaignStore());
const { data: table, isLoading } = useLibraryRollTable(() => tableId);
const { mutateAsync: useIt, isPending: using } = useCopyLibraryRollTableToCampaign();

const ask = useAskUiStore();
/** A library entry has no id; the parts list keys its rows on one. */
const culturePartEntries = computed(() =>
  (table.value?.entries ?? []).map((e, i): RollTableEntry => ({ ...e, id: `part-${i}`, encounter_id: null })),
);
const resolver = useTableResolver(() => referencesTables(table.value?.entries ?? []));
const nameOf = (id: string) => resolver.nameOf(id) ?? (resolver.isLoading.value ? "…" : null);

async function useInCampaign() {
  if (!table.value) return;
  try {
    const copy = await useIt(table.value);
    emit("used", copy.id);
  } catch (e: unknown) {
    toast.error(toast.fromError(e));
  }
}
</script>
