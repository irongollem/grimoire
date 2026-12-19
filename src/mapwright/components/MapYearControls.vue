<template>
  <YearSlider :year="year" :today="timeline.today" :founded="timeline.founded" :disabled="disabled" @year="(at, quality) => $emit('year', at, quality)">
    <template #said>
      <p v-if="said" class="text-body" role="status">{{ said.before }}<strong>{{ said.souls }}</strong>{{ said.after }}</p>
    </template>

    <div class="flex flex-col gap-1.5">
      <label for="map-founded" class="text-label-lg">Founded</label>
      <AppInput id="map-founded" :model-value="founded" @update:model-value="founded = $event" type="number" size="md" :disabled="disabled" @change="keepYear('founded', $event)" />
      <p class="text-caption text-muted-foreground">{{ foundedFrom }}</p>
    </div>

    <ChoiceRow :row="growthRow" :disabled="disabled" />
    <ChoiceRow :row="declineRow" :disabled="disabled" />
    <ChoiceRow v-if="recipe.decline !== 'none'" :row="causeRow" :disabled="disabled" />
    <template v-if="recipe.decline !== 'none'">
      <p v-if="year !== null && year < timeline.since" class="text-caption text-muted-foreground">
        Not yet {{ recipe.decline }} in {{ year }} (from {{ timeline.since }}).
      </p>
      <div v-else class="flex items-center gap-2">
        <label for="map-since" class="shrink-0 text-label-lg">Since year</label>
        <AppInput id="map-since" :model-value="since" @update:model-value="since = $event" type="number" size="md" class="min-w-0 flex-1" :disabled="disabled" @change="keepYear('declineSince', $event)" />
      </div>
    </template>
  </YearSlider>
</template>

<script setup lang="ts">
/** The year on the map (#1456, decision 5): look back along the town's growth, and say when it began to fall. */
import { computed, ref, watch } from "vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import ChoiceRow, { choiceOptions, type Choice } from "@/mapwright/components/ChoiceRow.vue";
import YearSlider from "@/mapwright/components/YearSlider.vue";
import type { RecipeFinish } from "@/mapwright/composables/useTownPreview";
import { GROWTHS, MAX_YEAR, soulsSaid, type Growth, type Timeline } from "@/mapwright/lib/townYears";
import { DECLINE_CAUSES, DECLINES, type Decline, type DeclineCause } from "@/mapwright/public/ink";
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

const grouped = (n: number) => n.toLocaleString("en-US");

/** The sentence under the slider, its count apart so it can be set bold. */
const said = computed(() => {
  const standing = recipe.decline === "none" || (year !== null && year < timeline.since) ? "none" : recipe.decline;
  if (souls === null) return null;
  const count = grouped(soulsSaid(souls, standing));
  const line = (before: string, after: string) => ({ before, souls: count, after });
  if (year === null) return standing === "none" ? null : line("About ", " souls live here today.");
  if (standing === "ruined") return line(`In ${year} the place lay in ruins, with about `, " souls left.");
  if (standing === "abandoned") return line(`In ${year} the place stood abandoned, with about `, " souls left.");
  return line(`In ${year} about `, " souls lived here. Population above is today's.");
});

const foundedFrom = computed(() => {
  if (timeline.source === "atlas") return "The place's start year in the Atlas.";
  if (timeline.source === "chosen") return "The slider stops here.";
  if (timeline.source === "first") return "The calendar's first year. A place with a start year in the Atlas uses that.";
  return `Proposed from its size. A place with a start year in the Atlas uses that.`;
});

/** What each box shows: the year in force, and only while being typed in anything else. */
const founded = ref<string | number>(timeline.founded);
const since = ref<string | number>(timeline.since);
watch(() => timeline.founded, (now) => (founded.value = now));
watch(() => timeline.since, (now) => (since.value = now));

// The box is kept, not redrawn, so Enter leaves the keyboard in it.
function keepYear(field: "founded" | "declineSince", event: Event) {
  const box = event.target as HTMLInputElement;
  const typed = box.value.trim();
  const next = Number(typed);
  const taken = typed !== "" && Number.isInteger(next) && next <= timeline.today && next >= -MAX_YEAR;
  const inForce = field === "founded" ? timeline.founded : timeline.since;
  const shown = !taken ? inForce : field === "founded" ? next : Math.max(timeline.founded, next);
  (field === "founded" ? founded : since).value = shown;
  // A refused year leaves the ref as it was between two renders, so the box is written too.
  box.value = String(shown);
  if (!taken) return;
  if (field === "declineSince") emit("restyle", { declineSince: Math.max(timeline.founded, next) });
  else if (recipe.declineSince !== undefined && recipe.declineSince < next) emit("restyle", { founded: next, declineSince: next });
  else emit("restyle", { founded: next });
}

// The year looked at stays on the slider; a founding moved to today leaves nothing to look back on.
watch(
  () => [timeline.founded, timeline.today],
  () => {
    if (year === null) return;
    if (timeline.founded >= timeline.today) emit("year", null, "final");
    else if (year < timeline.founded) emit("year", timeline.founded, "final");
  },
);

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

/** Why it fell, which only a place in decline has; "None" leaves the field out of the recipe. */
const causeRow = computed<Choice>(() => {
  const options = choiceOptions(["none", ...DECLINE_CAUSES]);
  return {
    label: "Cause",
    square: options.length > 3,
    value: recipe.declineCause ?? "none",
    options,
    pick: (value: string) => emit("restyle", { declineCause: value === "none" ? undefined : (value as DeclineCause) }),
  };
});
</script>
