<template>
  <section v-if="kept && (canGenerate || state !== 'none')" class="flex flex-col items-start gap-2 border-t border-border pt-4" data-testid="paint-finish">
    <p v-if="state === 'current'" class="text-body">Painted from this map.</p>
    <p v-else-if="state === 'stale'" class="text-body">The painting is older than the map's plan.</p>

    <div v-if="canGenerate && state !== 'current'" class="flex flex-wrap items-center gap-2">
      <AppButton
        variant="outline"
        size="md"
        :icon="IconGenerate"
        :label="state === 'stale' ? 'Paint again' : 'Paint this map'"
        :disabled="held"
        @click="choosing = true"
      />
      <GenerationCostBadge :credits="cost" :show-balance="false" />
    </div>
    <AppButton v-if="state !== 'none'" variant="ghost" size="md" label="Back to the drawn map" :disabled="held" :loading="restoring" @click="restore" />
    <p v-if="unkept && (canGenerate || state !== 'none')" class="text-caption text-muted-foreground">
      {{ canGenerate && state !== "current" ? "Keep the map first. The painting is made from the kept map." : "Keep the map first." }}
    </p>
    <p v-if="restoreError" role="alert" class="text-body text-destructive">{{ restoreError }}</p>
  </section>
  <!-- Outside the section: a painting stays on screen whatever the place or the settings become. -->
  <PaintMapModal
    v-model:look="look"
    v-model:direction="direction"
    :open="modalOpen"
    :step="step"
    v-model:chosen="chosen"
    :takes="takeCount"
    :busy="phase === 'painting' && !!resultUrl"
    :cost="cost"
    :error="error"
    :result-url="resultUrl"
    :drawn-url="drawnUrl"
    :pins="place.map_pins"
    :drifted="drifted"
    :stranded="stranded"
    @save="saveFile"
    :saving="phase === 'saving'"
    @paint="paint"
    @retry="again"
    @accept="use"
    @leave="leaveIt"
    @close="choosing = false"
  />
</template>

<script setup lang="ts">
/**
 * The optional AI finish at the foot of a roll screen (#1456, M3d). It paints the kept map, never the one being
 * tried on screen, and it is the one place in Mapwright that shows a price.
 */
import { useEventListener } from "@vueuse/core";
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useAskPrefill } from "@/ai/ask/screens/useAskPrefill";
import GenerationCostBadge from "@/components/common/ai/GenerationCostBadge.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useOutOfCredits } from "@/composables/ai/useOutOfCredits";
import { useConfirm } from "@/composables/useConfirm";
import { creditsText } from "@/lib/ask/askCredits";
import { IconGenerate } from "@/lib/icons";
import PaintMapModal from "@/mapwright/components/PaintMapModal.vue";
import { usePaintMap } from "@/mapwright/composables/usePaintMap";
import { paintingState } from "@/mapwright/public/painting";
import { parseMapRecipe, type MapRecipe } from "@/mapwright/public/placeRecipe";
import { useCampaignStore } from "@/stores/campaign";
import type { Location } from "@/types/location.types";
import { MAP_PAINT_LOOKS, type MapPaintLookId } from "@edge-shared/mapStylePrompt.ts";

const { place, maker, unlettered, unkept, ready, leave } = defineProps<{
  /** The place as the screen opened it. */
  place: Location;
  maker: MapRecipe["maker"];
  unlettered: readonly string[];
  /** The screen holds work that is not on the kept map. */
  unkept: boolean;
  /** The places beneath are read, so their names are known. */
  ready: boolean;
  /** Back to the place, once its picture has been written. */
  leave: () => Promise<void>;
}>();

const route = useRoute();
const campaigns = useCampaignStore();
const { confirm } = useConfirm();
const { requireCredits } = useOutOfCredits();
const { phase, takeCount, chosen, resultUrl, drawnUrl, drifted, stranded, saved, cost, error, start, retry, accept, discard, backToDrawn, saveFile } = usePaintMap({
  place: () => place,
  unlettered: () => unlettered,
});

/** A painting needs a kept map of this maker's: its picture, and the frame it was drawn with. */
const kept = computed(() => {
  const recipe = parseMapRecipe(place.map_recipe);
  return !!recipe?.keptView && recipe.maker === maker && !!place.map_url;
});
const state = computed(() => paintingState(place, unlettered));
const canGenerate = computed(() => campaigns.canGenerate);

const choosing = ref(false);
const restoring = ref(false);
/** A failed paint says why in the dialog; only a failed way back says it here. */
const restoreError = ref<string | null>(null);
const look = ref<MapPaintLookId>(MAP_PAINT_LOOKS[0].id);
const direction = ref("");
/** No button here starts work while the screen differs from the kept map, or work is under way. */
const held = computed(() => unkept || !ready || phase.value !== "idle");

// A new try keeps the check screen, with the earlier painting on it.
const step = computed(() => (resultUrl.value ? "check" : phase.value === "painting" ? "painting" : "choose"));
const modalOpen = computed(() => !restoring.value && (choosing.value || phase.value !== "idle"));

// Ask Grimoire opens this screen with `?paint=1` and the DM's words. It opens the choice and never paints.
const asked = ref(route.query.paint === "1");
useAskPrefill("map_style", (text) => {
  direction.value = text.slice(0, 300);
  asked.value = true;
});
watch(
  () => asked.value && canGenerate.value && kept.value && !held.value,
  (open) => {
    if (!open) return;
    asked.value = false;
    choosing.value = true;
  },
  { immediate: true },
);

async function paint() {
  if (!(await requireCredits(cost.value))) return;
  await start(look.value, direction.value);
  // With a painting in hand the choice is done; a failure stays on it, with the reason.
  if (resultUrl.value) choosing.value = false;
}

async function again() {
  if (await requireCredits(cost.value)) await retry();
}

async function use() {
  if (await accept()) await leave();
}

const price = () => (cost.value === null ? "credits" : creditsText(cost.value));
const paidQuestion = () => `Leave this painting? It is already paid for, and painting again costs ${price()}.`;

async function leaveIt() {
  if (saved.value || (await confirm(paidQuestion(), { title: "Leave the painting", confirmLabel: "Leave it" }))) discard();
}

async function restore() {
  const agreed = await confirm("Go back to the drawn map? The painting goes. It was paid for, and painting again costs credits.", {
    title: "Back to the drawn map",
    confirmLabel: "Use the drawn map",
  });
  if (!agreed) return;
  restoring.value = true;
  restoreError.value = null;
  try {
    if (await backToDrawn()) await leave();
    else restoreError.value = error.value;
  } finally {
    restoring.value = false;
  }
}

/** What leaving the screen would lose; null when nothing. Restoring the drawn map finishes on its own. */
function leaveQuestion(): string | null {
  if (restoring.value || phase.value === "idle" || saved.value) return null;
  return resultUrl.value ? paidQuestion() : "The painting is still being made. If you leave now it is lost, and it may still be charged.";
}

useEventListener(window, "beforeunload", (event) => {
  if (leaveQuestion()) event.preventDefault();
});

/** A painting is being made or waits to be decided on: the screen must not be taken away under it. */
const holding = computed(() => phase.value !== "idle");

defineExpose({ leaveQuestion, restoring, holding });
</script>
