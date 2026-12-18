<template>
  <div class="flex flex-col gap-4 [@media(max-height:56rem)]:gap-3">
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

    <!-- The card is flush with the panel (no side border, no side padding, no torn Vellum edge: `data-unbounded`), so the rows keep the panel's full width and Ink only does not wrap. -->
    <!-- A short screen (a landscape tablet, a small window) tightens every gap and lifts Look above the shape sliders, so the mood is within reach. -->
    <!-- Open on a desk or a tablet, shut on a phone: six rows of choices are a screen of their own up there. -->
    <AccordionSection v-model:open="lookOpen" title="Look" data-unbounded class="border-x-0 bg-transparent [&>button]:px-0 [&>div]:px-0 [@media(max-height:56rem)]:order-1">
      <div class="flex flex-col gap-4 [@media(max-height:56rem)]:gap-2">
        <ChoiceRow v-for="row in lookRows" :key="row.label" :row="row" :disabled="disabled" />
      </div>
    </AccordionSection>

    <ChoiceRow :row="unitsRow" :disabled="disabled" class="[@media(max-height:56rem)]:order-4" />
  </div>
</template>

<script setup lang="ts">
/** The controls that shape a town (#1456, design 12 frame 05). It holds nothing: every change is an event. */
import { computed, ref } from "vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import AppButton from "@/components/common/controls/AppButton.vue";
import AccordionSection from "@/components/common/AccordionSection.vue";
import ChoiceRow, { type Choice } from "@/mapwright/components/ChoiceRow.vue";
import RecipeSlider from "@/mapwright/components/RecipeSlider.vue";
import {
  CULTURES,
  DECLINES,
  HANDS,
  LIGHTS,
  PAINTS,
  SEASONS,
  WATER_KINDS,
  type Culture,
  type Decline,
  type Hand,
  type Light,
  type MapUnits,
  type Mood,
  type Paint,
  type Season,
  type WaterKind,
} from "@/mapwright/public/ink";
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { TownRecipe } from "@/mapwright/public/town";
import { SLIDER_STEPS, sliderAtSouls, soulsAtSlider } from "@/mapwright/lib/town/populationScale";

const { recipe, units, disabled = false, standing = null } = defineProps<{
  recipe: PlaceRecipe;
  units: MapUnits;
  disabled?: boolean;
  /** The souls standing on the drawing of this recipe; null while there is none to speak of. */
  standing?: number | null;
}>();

const emit = defineEmits<{
  change: [patch: Partial<TownRecipe>, quality: "draft" | "final"];
  restyle: [patch: { hand?: Hand; paint?: Paint; culture?: Culture; decline?: Decline; mood?: Partial<Mood> }];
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

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const options = <T extends string>(values: readonly T[]) => values.map((value) => ({ value, label: capital(value) }));

const PAINT_LABELS: Record<Paint, string> = { watercolour: "Watercolour", flat: "Flat", ink: "Ink only" };
const paintOptions = PAINTS.map((value) => ({ value, label: PAINT_LABELS[value] }));

const isMobile = useIsMobile();
const lookOpen = ref(!isMobile.value);

const lookRows = computed<Choice[]>(() => [
  {
    label: "Hand",
    value: recipe.hand as string,
    options: options<string>(HANDS),
    pick: (value: string) => emit("restyle", { hand: value as Hand }),
  },
  {
    label: "Paint",
    value: recipe.paint as string,
    options: paintOptions as { value: string; label: string }[],
    pick: (value: string) => emit("restyle", { paint: value as Paint }),
  },
  {
    label: "Culture",
    value: recipe.culture as string,
    options: options<string>(CULTURES),
    pick: (value: string) => emit("restyle", { culture: value as Culture }),
  },
  {
    label: "Decline",
    value: recipe.decline as string,
    options: options<string>(DECLINES),
    pick: (value: string) => emit("restyle", { decline: value as Decline }),
  },
  {
    label: "Light",
    value: recipe.mood.light as string,
    options: options<string>(LIGHTS),
    pick: (value: string) => emit("restyle", { mood: { light: value as Light } }),
  },
  {
    label: "Season",
    value: recipe.mood.season as string,
    options: options<string>(SEASONS),
    pick: (value: string) => emit("restyle", { mood: { season: value as Season } }),
  },
  {
    label: "Water",
    value: recipe.mood.water as string,
    options: options<string>(WATER_KINDS),
    pick: (value: string) => emit("restyle", { mood: { water: value as WaterKind } }),
  },
]);

const unitsRow = computed<Choice>(() => ({
  label: "Units",
  value: units as string,
  options: options<string>(["feet", "metres"]),
  pick: (value: string) => emit("units", value as MapUnits),
}));
</script>
