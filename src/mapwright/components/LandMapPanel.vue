<template>
  <div class="flex flex-col gap-4 [@media(max-height:56rem)]:gap-3">
    <RecipeSlider
      v-for="slider in SHAPE_SLIDERS"
      :key="slider.key"
      :label="slider.label"
      :value="percent(recipe.land[slider.key])"
      :marks="slider.marks"
      :disabled="disabled"
      @commit="(at) => $emit('change', { [slider.key]: at / 100 })"
    />

    <slot name="year" />

    <ChoiceRow :row="realmsRow" :disabled="disabled" class="[@media(max-height:56rem)]:order-3" />

    <!-- A short screen lifts Look above Realms and Units, as on the town screen. -->
    <LookSection
      :recipe="recipe"
      :disabled="disabled"
      class="[@media(max-height:56rem)]:order-1"
      @restyle="(patch) => $emit('restyle', patch)"
    />

    <ChoiceRow :row="unitsRow" :disabled="disabled" class="[@media(max-height:56rem)]:order-4" />
  </div>
</template>

<script setup lang="ts">
/** The controls that shape a land (#1456, design 12 frame 07). It holds nothing: every change is an event. */
import { computed } from "vue";
import ChoiceRow, { choiceOptions, type Choice } from "@/mapwright/components/ChoiceRow.vue";
import LookSection, { type LookPatch } from "@/mapwright/components/LookSection.vue";
import RecipeSlider from "@/mapwright/components/RecipeSlider.vue";
import type { MapUnits } from "@/mapwright/public/ink";
import { ZONINGS, type LandRecipe, type Zoning } from "@/mapwright/public/land";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";

const { recipe, units, disabled = false } = defineProps<{
  recipe: LandMapRecipe;
  units: MapUnits;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  change: [patch: Partial<LandRecipe>];
  restyle: [patch: LookPatch & { zoning?: Zoning }];
  units: [units: MapUnits];
}>();

const SHAPE_SLIDERS = [
  { key: "landmass", label: "Land mass", marks: ["Islands of sea", "Mostly land"] },
  { key: "broken", label: "Broken up", marks: ["One continent", "Archipelago"] },
] as const;

const percent = (share: number) => Math.round(share * 100);

const realmsRow = computed<Choice>(() => ({
  label: "Realms",
  value: recipe.zoning,
  options: choiceOptions(ZONINGS),
  pick: (value: string) => emit("restyle", { zoning: value as Zoning }),
}));

const unitsRow = computed<Choice>(() => ({
  label: "Units",
  value: units as string,
  options: [
    { value: "feet", label: "Miles" },
    { value: "metres", label: "Kilometres" },
  ],
  pick: (value: string) => emit("units", value as MapUnits),
}));
</script>
