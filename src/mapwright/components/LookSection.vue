<template>
  <!-- The card is flush with the panel (no side border, no side padding, no torn Vellum edge: `data-unbounded`), so the rows keep the panel's full width and Ink only does not wrap. -->
  <!-- Open on a desk or a tablet, shut on a phone: six rows of choices are a screen of their own up there. -->
  <AccordionSection v-model:open="open" title="Look" data-unbounded class="border-x-0 bg-transparent [&>button]:px-0 [&>div]:px-0">
    <div class="flex flex-col gap-4 [@media(max-height:56rem)]:gap-2">
      <ChoiceRow v-for="row in rows" :key="row.label" :row="row" :disabled="disabled" />
    </div>
  </AccordionSection>
</template>

<script lang="ts">
import type { Culture, Light, Mood, Paint, PickedHand, Season, WaterKind } from "@/mapwright/public/ink";

/** What the Look rows change: one field at a time, the mood's own nested. */
export type LookPatch = { hand?: PickedHand; paint?: Paint; culture?: Culture; mood?: Partial<Mood> };
</script>

<script setup lang="ts">
/** How a rolled map looks, whichever maker drew it (#1456): hand, paint, culture and mood. */
import { computed, ref } from "vue";
import AccordionSection from "@/components/common/AccordionSection.vue";
import { useIsMobile } from "@/composables/useBreakpoint";
import ChoiceRow, { choiceOptions, type Choice } from "@/mapwright/components/ChoiceRow.vue";
import { CULTURES, PICKED_HANDS, LIGHTS, PAINTS, SEASONS, WATER_KINDS } from "@/mapwright/public/ink";

const { recipe, disabled = false } = defineProps<{
  recipe: { hand: PickedHand; paint: Paint; culture: Culture; mood: Mood };
  disabled?: boolean;
}>();

const emit = defineEmits<{ restyle: [patch: LookPatch] }>();

const PAINT_LABELS: Record<Paint, string> = { watercolour: "Watercolour", flat: "Flat", ink: "Ink only" };
const paintOptions = PAINTS.map((value) => ({ value, label: PAINT_LABELS[value] }));

const isMobile = useIsMobile();
const open = ref(!isMobile.value);

const rows = computed<Choice[]>(() => [
  {
    label: "Hand",
    value: recipe.hand,
    options: choiceOptions(PICKED_HANDS),
    pick: (value: string) => emit("restyle", { hand: value as PickedHand }),
  },
  {
    label: "Paint",
    value: recipe.paint,
    options: paintOptions,
    pick: (value: string) => emit("restyle", { paint: value as Paint }),
  },
  {
    label: "Culture",
    value: recipe.culture,
    options: choiceOptions(CULTURES),
    pick: (value: string) => emit("restyle", { culture: value as Culture }),
  },
  {
    label: "Light",
    value: recipe.mood.light,
    options: choiceOptions(LIGHTS),
    pick: (value: string) => emit("restyle", { mood: { light: value as Light } }),
  },
  {
    label: "Season",
    value: recipe.mood.season,
    options: choiceOptions(SEASONS),
    pick: (value: string) => emit("restyle", { mood: { season: value as Season } }),
  },
  {
    label: "Water",
    value: recipe.mood.water,
    options: choiceOptions(WATER_KINDS),
    pick: (value: string) => emit("restyle", { mood: { water: value as WaterKind } }),
  },
]);
</script>
