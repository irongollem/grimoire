<template>
  <div class="flex flex-col gap-3 border-y border-border py-3 [@media(max-height:56rem)]:gap-2 [@media(max-height:56rem)]:py-2">
    <RecipeSlider
      label="Year"
      :value="year ?? timeline.today"
      :min="timeline.founded"
      :max="timeline.today"
      :step="1"
      :marks="[`${timeline.founded}, founded`, 'Today']"
      :value-text="yearText"
      :disabled="disabled || timeline.founded >= timeline.today"
      @input="(at) => look(at, 'draft')"
      @commit="(at) => look(at, 'final')"
    />
    <p v-if="said" class="text-body" role="status">{{ said }}</p>
    <template v-if="year !== null">
      <AppButton variant="outline" size="md" class="justify-center" label="Back to today" :disabled="disabled" @click="$emit('year', null, 'final')" />
      <p class="text-caption text-muted-foreground">Looking back changes nothing you keep.</p>
    </template>

    <div class="flex flex-col gap-1.5">
      <label for="map-founded" class="text-label-lg">Founded</label>
      <AppInput id="map-founded" :key="refused" :model-value="timeline.founded" type="number" size="md" :disabled="disabled" @change="keepYear('founded', $event)" />
      <p class="text-caption text-muted-foreground">{{ foundedFrom }}</p>
    </div>

    <ChoiceRow :row="growthRow" :disabled="disabled" />
    <ChoiceRow :row="declineRow" :disabled="disabled" />
    <template v-if="recipe.decline !== 'none'">
      <div class="flex items-center gap-2">
        <label for="map-since" class="shrink-0 text-label-lg">Since year</label>
        <AppInput id="map-since" :key="refused" :model-value="timeline.since" type="number" size="md" class="min-w-0 flex-1" :disabled="disabled" @change="keepYear('declineSince', $event)" />
      </div>
      <p v-if="year !== null && year < timeline.since" class="text-caption text-muted-foreground">
        Not yet {{ recipe.decline }} in {{ year }} (from {{ timeline.since }}).
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
/** The year on the map (#1456, decision 5): look back along the town's growth, and say when it began to fall. */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import ChoiceRow, { type Choice } from "@/mapwright/components/ChoiceRow.vue";
import RecipeSlider from "@/mapwright/components/RecipeSlider.vue";
import type { RecipeFinish } from "@/mapwright/composables/useTownPreview";
import { GROWTHS, soulsSaid, type Growth, type Timeline } from "@/mapwright/lib/townYears";
import { DECLINES, type Decline } from "@/mapwright/public/ink";
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";

const { recipe, timeline, year, souls, disabled = false } = defineProps<{
  recipe: PlaceRecipe;
  timeline: Timeline;
  /** The year looked at; null is today. */
  year: number | null;
  /** The souls the drawing on screen houses; null before there is one. */
  souls: number | null;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  year: [year: number | null, quality: "draft" | "final"];
  restyle: [patch: RecipeFinish];
}>();

const look = (at: number, quality: "draft" | "final") => emit("year", at >= timeline.today ? null : at, quality);
const yearText = (at: number) => (at >= timeline.today ? `${timeline.today}, today` : String(at));
const grouped = (n: number) => n.toLocaleString("en-US");

const said = computed(() => {
  const standing = recipe.decline === "none" || (year !== null && year < timeline.since) ? "none" : recipe.decline;
  if (souls === null) return null;
  const left = grouped(soulsSaid(souls, standing));
  if (year === null) return standing === "none" ? null : `About ${left} souls live here today.`;
  if (standing === "ruined") return `In ${year} the place lay in ruins, with about ${left} souls left.`;
  if (standing === "abandoned") return `In ${year} the place stood abandoned, with about ${left} souls left.`;
  return `In ${year} about ${left} souls lived here. Population above is today's.`;
});

const foundedFrom = computed(() => {
  if (timeline.source === "atlas") return "The place's start year in the Atlas.";
  if (timeline.source === "chosen") return "The slider stops here.";
  if (timeline.source === "first") return "The calendar's first year. A place with a start year in the Atlas uses that.";
  return `Proposed from its size. A place with a start year in the Atlas uses that.`;
});

/** Bumped to draw the boxes afresh: an emptied or half-typed one goes back to the year in force. */
const refused = ref(0);

function keepYear(field: "founded" | "declineSince", event: Event) {
  const typed = (event.target as HTMLInputElement).value.trim();
  const next = Number(typed);
  if (typed === "" || !Number.isInteger(next) || next > timeline.today) {
    refused.value += 1;
    return;
  }
  emit("restyle", { [field]: next });
}

const GROWTH_LABELS: Record<Growth, string> = { steady: "Steadily", early: "Early", late: "Late" };
const growthRow = computed<Choice>(() => ({
  label: "Grew",
  value: timeline.growth,
  options: GROWTHS.map((value) => ({ value, label: GROWTH_LABELS[value] })),
  pick: (value: string) => emit("restyle", { growth: value as Growth }),
}));

const declineRow = computed<Choice>(() => ({
  label: "Decline",
  square: true,
  value: recipe.decline,
  options: DECLINES.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) })),
  pick: (value: string) => emit("restyle", { decline: value as Decline }),
}));
</script>
