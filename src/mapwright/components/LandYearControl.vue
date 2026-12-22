<template>
  <YearSlider :year="year" :today="today" :founded="founded" :ago="ago" :disabled="disabled" @year="(at, quality) => $emit('year', at, quality)">
    <template #said>
      <p v-if="said" class="text-body" role="status">{{ said }}</p>
    </template>
  </YearSlider>
</template>

<script setup lang="ts">
/** The year on a land (#1456, design 12 frame 09): look back only. Nothing here is stored. */
import { computed } from "vue";
import YearSlider from "@/mapwright/components/YearSlider.vue";
import { agoSaid } from "@/mapwright/lib/townYears";

const { year, today, founded, ago = false, disabled = false } = defineProps<{
  /** The year looked at; null is today. */
  year: number | null;
  today: number;
  founded: number;
  ago?: boolean;
  disabled?: boolean;
}>();

defineEmits<{ year: [year: number | null, quality: "draft" | "final"] }>();

const said = computed(() => {
  if (year === null) return null;
  const age = year - founded;
  const when = ago ? agoSaid(today - year) : `In ${year}`;
  if (age <= 0) return `${when} the land was newly settled.`;
  if (ago) return `${when}. Only what stood by then is drawn.`;
  return `${when}, ${age === 1 ? "1 year" : `${age} years`} after the founding. Only what stood by then is drawn.`;
});
</script>
