<template>
  <div class="flex flex-col gap-4 [@media(max-height:56rem)]:gap-3">
    <RecipeSlider
      v-for="slider in MASS_SLIDERS"
      :key="slider.key"
      :label="slider.label"
      :value="percent(recipe.land[slider.key])"
      :marks="slider.marks"
      :disabled="disabled"
      @commit="(at) => $emit('change', { [slider.key]: at / 100 })"
    />

    <slot name="year" />

    <!-- The fall is drawn, not rolled, so it lives here whether or not the land has a calendar to look back along. -->
    <DeclineRows
      :decline="recipe.decline"
      :cause="recipe.declineCause"
      :disabled="disabled"
      @decline="(decline) => $emit('restyle', { decline })"
      @cause="(declineCause) => $emit('restyle', { declineCause })"
    />

    <!-- Shut until used: the four sliders below are the land's fine grain, and the first roll is right without them. -->
    <AccordionSection v-model:open="terrainOpen" title="Terrain" data-unbounded class="border-x-0 bg-transparent [&>button]:px-0 [&>div]:px-0">
      <div class="flex flex-col gap-4 [@media(max-height:56rem)]:gap-3">
        <RecipeSlider
          v-for="slider in TERRAIN_SLIDERS"
          :key="slider.key"
          :label="slider.label"
          :value="percent(recipe.land[slider.key])"
          :marks="slider.marks"
          :disabled="disabled"
          @commit="(at) => $emit('change', { [slider.key]: at / 100 })"
        />
      </div>
    </AccordionSection>

    <!-- A short screen lifts Look above Realms and Units, as on the town screen. -->
    <LookSection
      :recipe="recipe"
      :disabled="disabled"
      class="[@media(max-height:56rem)]:order-1"
      @restyle="(patch) => $emit('restyle', patch)"
    />

    <div class="flex flex-col gap-4 [@media(max-height:56rem)]:order-3 [@media(max-height:56rem)]:gap-3">
      <ChoiceRow :row="realmsRow" :disabled="disabled" />
      <RecipeSlider
        label="Contested"
        :value="percent(recipe.land.contested)"
        :marks="CONTESTED_MARKS"
        :disabled="disabled"
        @commit="(at) => $emit('change', { contested: at / 100 })"
      />
      <ChoiceRow :row="bordersRow" :disabled="disabled" />
    </div>

    <ChoiceRow :row="unitsRow" :disabled="disabled" class="[@media(max-height:56rem)]:order-4" />
  </div>
</template>

<script lang="ts">
import type { LookPatch } from "@/mapwright/components/LookSection.vue";
import type { Decline, DeclineCause } from "@/mapwright/public/ink";
import type { Zoning } from "@/mapwright/public/land";

/** What the panel restyles: the look, the border drawing and the fall, none of which regenerates the land. */
export type LandRestyle = LookPatch & { zoning?: Zoning; decline?: Decline; declineCause?: DeclineCause };
</script>

<script setup lang="ts">
/** The controls that shape a land (#1456, design 12 frame 07). It holds nothing: every change is an event. */
import { computed, ref } from "vue";
import AccordionSection from "@/components/common/AccordionSection.vue";
import ChoiceRow, { choiceOptions, type Choice } from "@/mapwright/components/ChoiceRow.vue";
import DeclineRows from "@/mapwright/components/DeclineRows.vue";
import LookSection from "@/mapwright/components/LookSection.vue";
import RecipeSlider from "@/mapwright/components/RecipeSlider.vue";
import type { MapUnits } from "@/mapwright/public/ink";
import {
  DEFAULT_BROKEN,
  DEFAULT_RUGGED,
  DEFAULT_WET,
  DEFAULT_WOODED,
  MAX_REALMS,
  MIN_REALMS,
  ZONINGS,
  type LandRecipe,
} from "@/mapwright/public/land";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";

const { recipe, units, disabled = false } = defineProps<{
  recipe: LandMapRecipe;
  units: MapUnits;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  change: [patch: Partial<LandRecipe>];
  restyle: [patch: LandRestyle];
  units: [units: MapUnits];
}>();

const MASS_SLIDERS = [
  { key: "landmass", label: "Land mass", marks: ["Islands of sea", "Mostly land"] },
  { key: "settled", label: "Settled", marks: ["Empty", "Crowded"] },
] as const;

const TERRAIN_SLIDERS = [
  { key: "broken", label: "Broken up", marks: ["One continent", "Archipelago"] },
  { key: "rugged", label: "Rugged", marks: ["Rolling", "Mountainous"] },
  { key: "wet", label: "Wet", marks: ["Dry", "Rivers and lakes"] },
  { key: "wooded", label: "Wooded", marks: ["Open", "Forest"] },
] as const;

const CONTESTED_MARKS = ["Quiet borders", "Fought over"] as const;

// Open on arrival only when the land was rolled with one of its four set away from the middle.
const terrainOpen = ref(
  recipe.land.broken !== DEFAULT_BROKEN || recipe.land.rugged !== DEFAULT_RUGGED || recipe.land.wet !== DEFAULT_WET || recipe.land.wooded !== DEFAULT_WOODED,
);

const percent = (share: number) => Math.round(share * 100);

const realmsRow = computed<Choice>(() => ({
  label: "Realms",
  value: String(recipe.land.realms),
  options: Array.from({ length: MAX_REALMS - MIN_REALMS + 1 }, (_, i) => ({ value: String(MIN_REALMS + i), label: String(MIN_REALMS + i) })),
  pick: (value: string) => emit("change", { realms: Number(value) }),
}));

const bordersRow = computed<Choice>(() => ({
  label: "Borders",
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
