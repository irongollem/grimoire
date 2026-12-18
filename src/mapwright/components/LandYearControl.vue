<template>
  <div class="flex flex-col gap-3 border-y border-border py-3 [@media(max-height:56rem)]:gap-2 [@media(max-height:56rem)]:py-2">
    <RecipeSlider
      label="Year"
      :value="year ?? today"
      :min="founded"
      :max="today"
      :step="1"
      :marks="[`${founded}, founded`, 'Today']"
      :value-text="yearText"
      :disabled="disabled || founded >= today"
      @input="(at) => look(at, 'draft')"
      @commit="(at) => look(at, 'final')"
    />
    <template v-if="year !== null">
      <p class="text-body" role="status">{{ said }}</p>
      <AppButton variant="outline" size="md" class="justify-center" label="Back to today" :disabled="disabled" @click="$emit('year', null, 'final')" />
      <p class="text-caption text-muted-foreground">Looking back changes nothing you keep.</p>
    </template>
  </div>
</template>

<script setup lang="ts">
/** The year on a land (#1456, design 12 frame 09): look back only. Nothing here is stored. */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import RecipeSlider from "@/mapwright/components/RecipeSlider.vue";

const { year, today, founded, disabled = false } = defineProps<{
  /** The year looked at; null is today. */
  year: number | null;
  today: number;
  founded: number;
  disabled?: boolean;
}>();

const emit = defineEmits<{ year: [year: number | null, quality: "draft" | "final"] }>();

const look = (at: number, quality: "draft" | "final") => emit("year", at >= today ? null : at, quality);
const yearText = (at: number) => (at >= today ? `${today}, today` : String(at));

const said = computed(() => {
  if (year === null) return null;
  const age = year - founded;
  if (age <= 0) return `In ${year} the land was newly settled.`;
  return `In ${year}, ${age === 1 ? "1 year" : `${age} years`} after the founding. Only what stood by then is drawn.`;
});
</script>
