<template>
  <section class="flex min-w-0 flex-col gap-1.5" :aria-label="title">
    <h4 class="text-eyebrow font-semibold text-muted-foreground">{{ title }}</h4>

    <p v-if="!parts.length" class="rounded-md border border-dashed border-border px-3 py-4 text-center text-caption italic text-muted-foreground">
      {{ readonly ? "None." : "None yet." }}
    </p>

    <div
      v-for="part in parts"
      :key="part.id"
      class="flex flex-col gap-0.5"
      data-testid="culture-part"
    >
      <div class="flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1">
        <template v-if="readonly">
          <span class="min-w-0 flex-1 truncate text-body font-bold text-foreground">{{ part.label }}</span>
          <span class="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-label text-primary">{{ part.concept }}</span>
        </template>
        <template v-else>
          <AppInput
            :model-value="part.label"
            size="body-xs"
            tone="filled"
            :placeholder="which === 'start' ? 'Gull' : '-wick'"
            :aria-label="`${title}: text`"
            class="min-w-0 flex-1"
            @update:model-value="patch(part.id, { label: String($event) })"
          />
          <AppInput
            :model-value="part.concept ?? ''"
            size="body-xs"
            tone="filled"
            placeholder="meaning"
            :aria-label="`${title}: concept`"
            :aria-invalid="(part.concept ?? '').trim() === ''"
            class="w-28 shrink-0"
            @update:model-value="patch(part.id, { concept: String($event) })"
          />
          <AppButton
            variant="ghost"
            tone="danger"
            size="icon-xs"
            :icon="IconDelete"
            tooltip="Remove part"
            @click="remove(part.id)"
          />
        </template>
      </div>
      <p
        v-if="!readonly && partProblem(part)"
        class="text-caption font-semibold text-destructive"
        role="alert"
      >{{ partProblem(part) }}</p>
    </div>

    <AppButton
      v-if="!readonly"
      variant="subtle"
      size="sm"
      :icon="IconAdd"
      :label="which === 'start' ? 'Add a start' : 'Add an end'"
      class="self-start"
      @click="add"
    />
  </section>
</template>

<script setup lang="ts">
/**
 * One column of a name culture's parts (#1449, frame 12): the Starts or the Ends. Each part is a roll table
 * entry (text, slot, concept); the column edits the whole entry list it is given and touches only its own slot.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { IconAdd, IconDelete } from "@/lib/icons";
import { newPart, partProblem } from "@/lib/dungeon-features/cultureEditor";
import type { NamePartSlot, RollTableEntry } from "@/types/rollTable.types";

const { which, readonly = false } = defineProps<{
  /** Which list the column is. */
  which: NamePartSlot;
  readonly?: boolean;
}>();
/** Every entry of the culture, both columns: this column shows and edits the ones of its own slot. */
const entries = defineModel<RollTableEntry[]>({ required: true });

const title = computed(() => (which === "start" ? "Starts" : "Ends"));
const parts = computed(() => entries.value.filter((e) => e.slot === which));

function patch(id: string, change: Partial<RollTableEntry>) {
  entries.value = entries.value.map((e) => (e.id === id ? { ...e, ...change } : e));
}
function remove(id: string) {
  entries.value = entries.value.filter((e) => e.id !== id);
}
function add() {
  entries.value = [...entries.value, newPart(which)];
}
</script>
