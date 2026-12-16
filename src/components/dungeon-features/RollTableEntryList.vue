<template>
  <div v-if="!entries.length" class="rounded-md border border-dashed border-border px-4 py-8 text-center text-body text-muted-foreground italic">
    No entries yet.
  </div>
  <div v-else class="flex flex-col gap-1.5">
    <div
      v-for="(entry, index) in entries"
      :key="entry.id ?? index"
      class="flex items-start gap-3 rounded-md border border-border bg-card px-3 py-2"
    >
      <!-- The faces that land here, or the entry's share of a weighted table. -->
      <span class="shrink-0 text-label-lg font-bold text-primary/80 bg-primary/10 rounded px-2 py-0.5 min-w-12 text-center">
        <template v-if="weighted">weight {{ weightOf(entry) }}</template>
        <template v-else>{{ entry.min === entry.max ? entry.min : `${entry.min}–${entry.max}` }}</template>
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
        <span class="text-body text-foreground">
          <template v-for="(segment, at) in labelSegments(entry.label)" :key="at">
            <span v-if="segment.kind === 'table'" :class="chipClass(false)">{{ chipText(nameOf(segment.id)) }}</span>
            <template v-else>{{ segment.text }}</template>
          </template>
          <template v-if="!entry.label">—</template>
        </span>
        <span v-if="entry.roll_twice" class="self-start text-label text-muted-foreground">Roll twice</span>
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
</template>

<script setup lang="ts">
/** A roll table's entries, read only: the own table's view and the library sheet (#1449). */
import AppButton from "@/components/common/controls/AppButton.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { labelSegments } from "@/lib/rollTables/refs";
import { chipClass, chipText } from "@/lib/rollTables/tableField";
import { weightOf } from "@/lib/rollTables/weights";
import { entryRefKey, type EntryPicture } from "@/lib/tableQuestions/options";
import type { RollTableEntry } from "@/types/rollTable.types";

/** A library entry has no id, picture, blurb or encounter. */
type ListedEntry = Pick<RollTableEntry, "min" | "max" | "label" | "weight" | "roll_twice" | "notes"> &
  Partial<Pick<RollTableEntry, "id" | "ref" | "blurb" | "encounter_id">>;

const { entries, weighted, nameOf, pictures } = defineProps<{
  entries: readonly ListedEntry[];
  weighted: boolean;
  nameOf: (id: string) => string | null;
  pictures?: ReadonlyMap<string, EntryPicture>;
}>();

function pictureFor(entry: ListedEntry) {
  return entry.ref ? pictures?.get(entryRefKey(entry.ref)) ?? null : null;
}
</script>
