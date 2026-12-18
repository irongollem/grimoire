<template>
  <SegmentedControl
    :model-value="maker"
    :options="MAKERS"
    aria-label="Kind of map"
    :disabled="disabled"
    block
    @update:model-value="$emit('pick', $event)"
  />
</template>

<script setup lang="ts">
/** Which maker rolls this place's map (#1456): the Atlas rung proposes one, and the DM may take the other. */
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import type { generatorFor } from "@/mapwright/public/placeRecipe";

type Maker = NonNullable<ReturnType<typeof generatorFor>>;

const { maker, disabled = false } = defineProps<{ maker: Maker; disabled?: boolean }>();

defineEmits<{ pick: [maker: Maker] }>();

const MAKERS = [
  { value: "town", label: "Town map" },
  { value: "land", label: "Land map" },
] as const;
</script>
