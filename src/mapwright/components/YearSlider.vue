<template>
  <div class="flex flex-col gap-3 border-y border-border py-3 [@media(max-height:56rem)]:gap-2 [@media(max-height:56rem)]:py-2">
    <RecipeSlider
      label="Year"
      :value="year ?? today"
      :min="founded"
      :max="today"
      :step="1"
      :marks="[`${ago ? agoSaid(today - founded) : founded}, founded`, 'Today']"
      :value-text="yearText"
      :disabled="disabled || founded >= today"
      @input="(at) => look(at, 'draft')"
      @commit="(at) => look(at, 'final')"
    />
    <slot name="said" />
    <template v-if="year !== null">
      <AppButton variant="outline" size="md" class="justify-center" label="Back to today" :disabled="disabled" @click="$emit('year', null, 'final')" />
      <p class="text-caption text-muted-foreground">Looking back changes nothing you keep.</p>
    </template>
    <slot />
  </div>
</template>

<script setup lang="ts">
/** The year on a rolled map (#1456, decision 5 and frame 09): looks back only, and the maker says what stood then. */
import AppButton from "@/components/common/controls/AppButton.vue";
import RecipeSlider from "@/mapwright/components/RecipeSlider.vue";
import { agoSaid } from "@/mapwright/lib/townYears";

const { year, today, founded, ago = false, disabled = false } = defineProps<{
  /** The year looked at; null is today. */
  year: number | null;
  today: number;
  founded: number;
  /** A calendar too young for a history: say the years as "years ago". */
  ago?: boolean;
  disabled?: boolean;
}>();

const emit = defineEmits<{ year: [year: number | null, quality: "draft" | "final"] }>();

const look = (at: number, quality: "draft" | "final") => emit("year", at >= today ? null : at, quality);
const yearText = (at: number) => {
  if (ago) return at >= today ? "Today" : agoSaid(today - at);
  return at >= today ? `${today}, today` : String(at);
};
</script>
