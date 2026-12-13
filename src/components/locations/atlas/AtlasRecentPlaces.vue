<template>
  <section v-if="places.length" class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
    <h2 class="text-label font-bold text-muted-foreground">Recently opened</h2>
    <ul class="flex flex-col gap-0.5">
      <li v-for="{ loc, parentName } in places" :key="loc.id">
        <AppButton
          variant="ghost"
          size="sm"
          block
          class="min-w-0 justify-start gap-2 rounded-md px-2 hover:bg-muted"
          @click="$emit('select', loc.id)"
        >
          <span
            class="h-2 w-2 shrink-0 rounded-full"
            :style="{ backgroundColor: LOCATION_TYPE_COLORS[loc.location_type] }"
          />
          <span class="min-w-0 truncate text-left text-label-lg text-foreground/90">
            {{ loc.name || "Unnamed Location" }}
          </span>
          <span class="shrink-0 text-caption text-muted-foreground">
            {{ LOCATION_TYPE_LABELS[loc.location_type] }}
          </span>
          <span
            v-if="parentName"
            class="min-w-0 truncate text-caption-sm text-muted-foreground/70 italic"
          >
            in {{ parentName }}
          </span>
        </AppButton>
      </li>
    </ul>
  </section>

  <div v-else class="flex flex-1 items-center justify-center p-8">
    <p class="max-w-xs text-center text-body text-muted-foreground italic">
      Pick a place to see what is inside it.
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { AtlasIndex } from "@/lib/locations/tree";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS } from "@/types/location.types";

const { index, ids } = defineProps<{
  index: AtlasIndex;
  /** Newest first. An id the index does not know (a deleted place) is skipped. */
  ids: string[];
}>();

defineEmits<{ select: [id: string] }>();

const places = computed(() =>
  ids.flatMap((id) => {
    const loc = index.byId.get(id);
    if (!loc) return [];
    const parent = loc.parent_id ? index.byId.get(loc.parent_id) : undefined;
    return [{ loc, parentName: parent?.name }];
  }),
);
</script>
