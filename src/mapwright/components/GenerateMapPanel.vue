<template>
  <div class="flex flex-col gap-4 [@media(max-height:56rem)]:gap-3">
    <div v-if="starts" class="flex flex-col gap-1.5 [@media(max-height:56rem)]:gap-0.5">
      <span class="text-label-lg [@media(max-height:56rem)]:text-label">Start from</span>
      <div class="grid grid-cols-2 gap-1.5" role="group" aria-label="Start from">
        <AppButton
          v-for="point in STARTING_POINTS"
          :key="point.label"
          variant="outline"
          size="sm"
          class="justify-center"
          :label="point.label"
          :disabled="disabled"
          @click="$emit('change', startingPatch(point, recipe.town), 'final')"
        />
      </div>
    </div>

    <RecipeSlider
      label="Population"
      :value="sliderAtSouls(recipe.town.population)"
      :max="SLIDER_STEPS"
      :step="1"
      :marks="BAND_MARKS"
      :value-text="soulsText"
      :disabled="disabled"
      @input="(at) => $emit('change', { population: soulsAtSlider(at) }, 'draft')"
      @commit="(at) => $emit('change', { population: soulsAtSlider(at) }, 'final')"
    />
    <p v-if="holds" class="-mt-2 text-caption text-muted-foreground" role="status">{{ holds }}</p>

    <slot name="year" />

    <div class="flex flex-col gap-4 [@media(max-height:56rem)]:order-3 [@media(max-height:56rem)]:gap-3">
      <div class="flex flex-col items-start gap-1">
        <RecipeSlider
          class="self-stretch"
          label="Order"
          :value="percent(recipe.town.order ?? UNSET_ORDER)"
          :marks="['Grown', 'Planned']"
          :value-text="orderText"
          :disabled="disabled"
          @commit="(at) => $emit('change', { order: at / 100 }, 'final')"
        />
        <AppButton
          v-if="recipe.town.order !== null"
          variant="link"
          size="inline-caption"
          label="Let the town choose"
          :disabled="disabled"
          @click="$emit('change', { order: null }, 'final')"
        />
      </div>

      <RecipeSlider
        v-for="slider in SHAPE_SLIDERS"
        :key="slider.key"
        :label="slider.label"
        :value="percent(recipe.town[slider.key])"
        :marks="slider.marks"
        :disabled="disabled"
        @commit="(at) => $emit('change', { [slider.key]: at / 100 }, 'final')"
      />
    </div>

    <!-- A short screen (a landscape tablet, a small window) tightens every gap and lifts Look above the shape sliders, so the mood is within reach. -->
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
/** The controls that shape a town (#1456, design 12 frame 05). It holds nothing: every change is an event. */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ChoiceRow, { choiceOptions, type Choice } from "@/mapwright/components/ChoiceRow.vue";
import LookSection, { type LookPatch } from "@/mapwright/components/LookSection.vue";
import RecipeSlider from "@/mapwright/components/RecipeSlider.vue";
import type { MapUnits } from "@/mapwright/public/ink";
import { STARTING_POINTS, startingPatch } from "@/mapwright/lib/place/startingPoints";
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { TownRecipe } from "@/mapwright/public/town";
import { SLIDER_STEPS, sliderAtSouls, soulsAtSlider } from "@/mapwright/lib/town/populationScale";

const { recipe, units, disabled = false, standing = null, starts = false } = defineProps<{
  recipe: PlaceRecipe;
  units: MapUnits;
  disabled?: boolean;
  /** The souls standing on the drawing of this recipe; null while there is none to speak of. */
  standing?: number | null;
  /** The ground is the town's own to choose: not while it follows the land above it. */
  starts?: boolean;
}>();

const emit = defineEmits<{
  change: [patch: Partial<TownRecipe>, quality: "draft" | "final"];
  restyle: [patch: LookPatch];
  units: [units: MapUnits];
}>();

const BAND_MARKS = ["Hamlet", "Village", "Town", "City"];
/** Where the Order thumb rests while the town chooses. */
const UNSET_ORDER = 0.5;
const SHAPE_SLIDERS = [
  { key: "sprawl", label: "Sprawl", marks: ["Huddled", "Spread out"] },
  { key: "fortification", label: "Fortification", marks: ["Open", "Walled"] },
  { key: "greenery", label: "Greenery", marks: ["Bare", "Wooded"] },
] as const;

const percent = (share: number) => Math.round(share * 100);
const soulsText = (at: number) => `${soulsAtSlider(at).toLocaleString("en-US")} souls`;

/** Rough land holds fewer than the slider asks. A few dwellings short is rounding, not a full map. */
const holds = computed(() => {
  const asked = recipe.town.population;
  if (standing === null || standing >= asked - Math.max(50, asked * 0.05)) return null;
  return `This ground holds about ${(Math.round(standing / 100) * 100).toLocaleString("en-US")} souls.`;
});

function orderText(at: number): string {
  if (recipe.town.order === null && at === percent(UNSET_ORDER)) return "The town chooses";
  if (at < 30) return "Crooked";
  return at < 65 ? "Mixed" : "Ruler-straight";
}

const unitsRow = computed<Choice>(() => ({
  label: "Units",
  value: units as string,
  options: choiceOptions(["feet", "metres"]),
  pick: (value: string) => emit("units", value as MapUnits),
}));
</script>
