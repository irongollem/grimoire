<template>
  <!-- No backdrop dismiss: it holds the DM's words, a render in flight, or a paid painting. -->
  <AppModal
    :open="open"
    :size="step === 'check' ? 'full' : 'md'"
    :panel-class="step === 'check' ? 'h-full' : undefined"
    labelled-by="paint-map-title"
    :backdrop-dismiss="false"
    :dismissable="step !== 'painting' && !saving && !busy"
    @close="step === 'check' ? $emit('leave') : $emit('close')"
  >
    <template v-if="step === 'choose'">
      <div class="flex flex-col gap-3 overflow-y-auto px-5 pt-5 pb-3">
        <h2 id="paint-map-title" class="text-heading-sm font-bold text-foreground">Paint this map</h2>
        <p class="text-body text-muted-foreground">
          Coasts, streets and buildings stay where they are, and the names go back on top. You see it before it replaces the drawn map.
        </p>
        <PaintChoices v-model:look="look" v-model:small-names="smallNames" v-model:direction="direction" :maker="maker" />
        <p v-if="error" role="alert" class="text-body text-destructive">{{ error }}</p>
      </div>
      <div class="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pt-2 pb-5">
        <GenerationCostBadge :credits="cost" class="mr-auto" />
        <AppButton variant="ghost" size="md" label="Cancel" @click="$emit('close')" />
        <AppButton variant="tinted" tone="caution" emphasis="solid" size="md" :icon="IconGenerate" label="Paint" @click="$emit('paint')" />
      </div>
    </template>

    <div v-else-if="step === 'painting'" class="flex flex-col items-center gap-3 px-5 py-10 text-center" role="status" aria-live="polite">
      <h2 id="paint-map-title" class="text-heading-sm font-bold text-foreground">Painting the map</h2>
      <BannerLoader class="h-16" />
      <p class="text-body italic">{{ currentLoadingQuote }}</p>
      <p class="text-caption text-muted-foreground tabular-nums">{{ elapsedLabel }} so far, usually about a minute</p>
    </div>

    <template v-else>
      <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 id="paint-map-title" class="text-heading-sm font-bold text-foreground">Check the painting</h2>
        <div class="flex flex-wrap gap-2">
          <SegmentedControl v-if="takes.length > 1" v-model="chosen" :options="takeOptions" wrap aria-label="Painting" />
          <SegmentedControl v-model="showing" :options="PICTURES" aria-label="Picture" />
          <SegmentedControl v-model="zoom" :options="ZOOMS" aria-label="Size" />
        </div>
        <p v-if="drifted" role="alert" class="w-full text-body text-destructive">
          The picture came back in a different shape. Check the pins before you accept.
        </p>
      </div>

      <div class="flex min-h-0 flex-1 flex-col overflow-auto bg-muted/40 p-2 [container-type:size]">
        <!-- The sheet's shape, so a pin's fractions land on it whatever its size on screen. -->
        <div
          class="@container relative m-auto aspect-[1600/1131] shrink-0"
          :class="zoom === 'fit' ? 'w-[min(100cqw,calc(100cqh*1600/1131))]' : 'w-400'"
          data-testid="paint-sheet"
        >
          <img
            v-if="shownUrl"
            :src="shownUrl"
            :alt="showing === 'painted' ? 'The painted map' : 'The drawn map'"
            class="h-full w-full"
          />
          <div
            v-for="pin in pins"
            :key="pin.child_location_id"
            class="pointer-events-none absolute -translate-x-1/2 -translate-y-1.5"
            :style="{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }"
          >
            <span class="mx-auto block size-3 rounded-full border-2 border-white bg-primary shadow" />
            <!-- On a phone the names would cover the map they are there to check; Full size shows them. -->
            <span class="mt-0.5 hidden rounded bg-black/70 px-1 text-caption whitespace-nowrap text-white @xl:block">{{ pin.child_name }}</span>
          </div>
          <!-- Not uploaded yet, so there is no record to look up by address. -->
          <AiGeneratedBadge v-if="showing === 'painted'" variant="chip" :provenance="PAINTED_BY_AI" />
        </div>
      </div>

      <div class="shrink-0 border-t border-border px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <p v-if="error" role="alert" class="mb-2 text-body text-destructive">{{ error }}</p>
        <!-- Under the painting, so what is wrong with it is in sight while the DM says what to change. -->
        <div v-if="changing" ref="choices" tabindex="-1" role="group" aria-label="Try again" class="flex flex-col gap-3 outline-none">
          <PaintChoices v-model:look="look" v-model:small-names="smallNames" v-model:direction="direction" :maker="maker" />
          <div class="flex flex-wrap items-center justify-end gap-2">
            <p class="w-full text-caption text-muted-foreground sm:mr-auto sm:w-auto">The {{ takes.length > 1 ? "paintings" : "painting" }} you have {{ takes.length > 1 ? "stay" : "stays" }}, to compare.</p>
            <AppButton variant="ghost" size="md" label="Cancel" @click="changing = false" />
            <AppButton
              variant="tinted"
              tone="caution"
              emphasis="solid"
              size="md"
              :icon="IconGenerate"
              :label="cost === null ? 'Paint' : `Paint · ${creditsText(cost)}`"
              @click="$emit('paint')"
            />
          </div>
        </div>
        <div v-else class="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <AppButton variant="ghost" size="md" class="sm:mr-auto" label="Leave it" :disabled="saving || busy" @click="$emit('leave')" />
          <!-- A painting the place can no longer take is kept as a file: accepting or paying again would only fail. -->
          <AppButton v-if="stranded" variant="primary" size="md" label="Save the painting as a file" :disabled="busy" @click="$emit('save')" />
          <AppButton
            v-if="!stranded"
            variant="outline"
            size="md"
            :icon="IconGenerate"
            :label="cost === null ? 'Try again' : `Try again · ${creditsText(cost)}`"
            :disabled="saving"
            :loading="busy"
            @click="change"
          />
          <AppButton v-if="!stranded" variant="primary" size="md" label="Use this painting" :loading="saving" :disabled="busy" @click="$emit('accept')" />
        </div>
      </div>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * The paint finish's one dialog (#1456, M3d): choose a look, wait, check. It only shows what it is told;
 * `PaintFinish` asks the questions and does the work.
 */
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import { currentLoadingQuote } from "@/ai/aiGenerationState";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AiGeneratedBadge from "@/components/common/ai/AiGeneratedBadge.vue";
import GenerationCostBadge from "@/components/common/ai/GenerationCostBadge.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import { creditsText } from "@/lib/ask/askCredits";
import { IconGenerate } from "@/lib/icons";
import PaintChoices from "@/mapwright/components/PaintChoices.vue";
import type { MapRecipe } from "@/mapwright/public/placeRecipe";
import type { MapPin } from "@/types/location.types";
import { MAP_PAINT_LOOKS, type MapPaintLookId } from "@edge-shared/mapStylePrompt.ts";

const PICTURES = [
  { value: "painted", label: "Painted" },
  { value: "drawn", label: "Drawn" },
] as const;
const ZOOMS = [
  { value: "fit", label: "Fit" },
  { value: "full", label: "Full size" },
] as const;
/** The label asks only whether there is a record. */
const PAINTED_BY_AI = {};

const { open, step, resultUrl, drawnUrl, takes, busy } = defineProps<{
  open: boolean;
  maker: MapRecipe["maker"];
  step: "choose" | "painting" | "check";
  cost: number | null;
  error: string | null;
  resultUrl: string | null;
  drawnUrl: string | null;
  pins: readonly MapPin[];
  drifted: boolean;
  stranded: boolean;
  /** The look of each painting held, oldest first. */
  takes: readonly MapPaintLookId[];
  /** A new try is being painted beside the ones held. */
  busy: boolean;
  saving: boolean;
}>();

defineEmits<{ paint: []; accept: []; save: []; leave: []; close: [] }>();

const look = defineModel<MapPaintLookId>("look", { required: true });
const direction = defineModel<string>("direction", { required: true });
const smallNames = defineModel<boolean>("smallNames", { required: true });
const chosen = defineModel<number>("chosen", { required: true });
const ORDINALS = ["First", "Second", "Third", "Fourth", "Fifth"];
/** The look is named only where it tells the paintings apart. */
const takeOptions = computed(() => {
  const mixed = new Set(takes).size > 1;
  return takes.map((id, i) => {
    const ordinal = ORDINALS[i] ?? `Number ${i + 1}`;
    return { value: i, label: mixed ? `${ordinal} · ${MAP_PAINT_LOOKS.find((l) => l.id === id)?.label ?? id}` : ordinal };
  });
});

/** The DM is saying what the next try should be. */
const changing = ref(false);
const choices = useTemplateRef<HTMLElement>("choices");
async function change() {
  changing.value = true;
  await nextTick();
  choices.value?.focus();
}
// Shut once the new try is under way, not on the press: without the credits it stays open.
watch([() => busy, () => step], () => (changing.value = false));

const showing = ref<"painted" | "drawn">("painted");
const zoom = ref<"fit" | "full">("fit");
// A new painting is looked at first.
watch(
  () => resultUrl,
  () => (showing.value = "painted"),
);
const shownUrl = computed(() => (showing.value === "painted" ? resultUrl : drawnUrl));

const elapsed = ref(0);
let timer: ReturnType<typeof setInterval> | null = null;
function stopTimer() {
  if (timer) clearInterval(timer);
  timer = null;
}
watch(
  () => step,
  (now) => {
    stopTimer();
    if (now !== "painting") return;
    elapsed.value = 0;
    timer = setInterval(() => (elapsed.value += 1), 1000);
  },
  { immediate: true },
);
onBeforeUnmount(stopTimer);
const elapsedLabel = computed(() => `${Math.floor(elapsed.value / 60)}:${String(elapsed.value % 60).padStart(2, "0")}`);
</script>
