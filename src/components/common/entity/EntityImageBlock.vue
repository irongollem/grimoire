<template>
  <div class="flex flex-col gap-0">
    <!-- Variant tabs (e.g. True Form / Alter Ego, Identified / Mundane, Picture / Cutout) -->
    <SegmentedControl
      v-if="variants && variants.length > 1"
      :model-value="activeVariantId ?? variants[0].id"
      :options="variantOptions"
      block
      size="sm"
      @update:model-value="emit('update:activeVariantId', $event)"
    />

    <ImageUpload
      :model-value="modelValue || null"
      :focal-point="focalPoint"
      :bucket="bucket"
      :show-focal-point="showFocalPoint"
      :folder-prefix="folderPrefix"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', $event ?? '')"
      @update:focal-point="emit('update:focalPoint', $event)"
    />

    <!-- Cutout-slot warning (#917 story 2): a definite (non-null) transparency
         check found none. Never shown on `null` (the check couldn't run) — see
         imageHasTransparency's own doc for why that's kept apart from `false`. -->
    <p v-if="hasTransparency === false" class="text-caption text-muted-foreground italic">
      This image has no transparent background, so it will print as a rectangle on the page.
    </p>

    <!-- Edit in the Illuminator (#1435): client-side tools, so not gated on AI. Done writes the baked picture through
         update:modelValue and the parent editor's own save path stores it. -->
    <AppButton
      v-if="showIlluminateButton"
      class="mt-2"
      variant="outline"
      fill="muted"
      size="sm"
      block
      tooltip="Edit this picture in the Illuminator"
      @click="illuminateOpen = true"
    >
      <template #icon>
        <IconBrush class="h-3.5 w-3.5" />
      </template>
      Illuminate
    </AppButton>

    <!-- AI generation — only when the parent opts in and the campaign allows AI -->
    <div v-if="showAiButton || showMiniButton || showCutoutButton || showRefineButton" class="mt-2 flex flex-col gap-1">
      <div class="flex gap-1.5">
        <AppButton
          v-if="showAiButton"
          variant="outline"
          fill="muted"
          size="sm"
          class="flex-1"
          :disabled="isGenerating || disabled"
          @click="runGenerate"
        >
          <template #icon>
            <IconGenerate class="h-3.5 w-3.5" :class="isGenerating ? 'animate-pulse text-primary' : ''" />
          </template>
          {{ isGenerating ? "Generating…" : (modelValue ? "Regenerate with AI" : "Generate with AI") }}
        </AppButton>
        <!-- Refine (#278): changes only what the DM describes in the picture that is there. Never on a cutout
             slot, where a repaint would lose the transparency. -->
        <AppButton
          v-if="showRefineButton"
          variant="outline"
          fill="muted"
          size="sm"
          class="shrink-0"
          tooltip="Change one thing in this picture"
          label="Refine"
          :disabled="isGenerating || isCutoutGenerating"
          @click="refineOpen = true"
        >
          <template #icon>
            <IconBrush class="h-3.5 w-3.5" />
          </template>
        </AppButton>
        <AppButton
          v-if="showMiniButton"
          variant="outline"
          fill="muted"
          size="sm"
          class="shrink-0"
          tooltip="Forge a 3D mini from this portrait"
          label="Mini"
          @click="goToMiniForge"
        >
          <template #icon>
            <VitruvianIcon class="text-sm" />
          </template>
        </AppButton>
        <!-- Cutout tab only (#917 story 5): makes the cutout FROM the entity's
             existing picture, so it never competes with "Generate with AI"/"Mini"
             for room in this row — the parent only sets cutoutFrom there. -->
        <AppButton
          v-if="showCutoutButton"
          variant="outline"
          fill="muted"
          size="sm"
          class="flex-1"
          :disabled="cutoutDisabled"
          :tooltip="cutoutFrom!.hasPicture ? undefined : 'Add a picture first'"
          @click="runCutoutGenerate"
        >
          <template #icon>
            <IconGenerate class="h-3.5 w-3.5" :class="isCutoutGenerating ? 'animate-pulse text-primary' : ''" />
          </template>
          {{ isCutoutGenerating ? "Cutting out…" : "Cut out from picture" }}
        </AppButton>
      </div>
      <div v-if="(showAiButton && !isGenerating) || (showCutoutButton && !isCutoutGenerating)" class="flex justify-center">
        <GenerationCostBadge v-if="showAiButton && !isGenerating" :credits="imageCost" :show-balance="false" />
        <GenerationCostBadge v-if="showCutoutButton && !isCutoutGenerating" :credits="cutoutCost" :show-balance="false" />
      </div>
      <p v-if="isGenerating || isCutoutGenerating" class="text-caption text-muted-foreground italic text-center">
        {{ currentLoadingQuote }}
      </p>
      <p v-if="error || cutoutError" class="text-caption text-destructive">{{ error || cutoutError }}</p>
    </div>
    <PictureIlluminator
      v-if="illuminateOpen && illuminable"
      :src="illuminable"
      name="this picture"
      :campaign-id="campaign.activeCampaignId"
      done-label="Done, use this picture"
      @done="onIlluminated"
      @cancel="illuminateOpen = false"
    />
    <RefinePictureDialog
      v-if="modelValue"
      :open="refineOpen"
      :picture-url="modelValue"
      :bucket="bucket"
      :folder-prefix="folderPrefix"
      :ai-kind="aiKind"
      :target-id="aiTargetId"
      @close="refineOpen = false"
      @refined="emit('update:modelValue', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import type { BucketId } from "@/lib/storage";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import ImageUpload from "@/components/common/media/ImageUpload.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import GenerationCostBadge from "@/components/common/ai/GenerationCostBadge.vue";
import VitruvianIcon from "@/components/common/media/VitruvianIcon.vue";
import RefinePictureDialog from "@/components/common/entity/RefinePictureDialog.vue";
import PictureIlluminator from "@/illuminator/public/components/PictureIlluminator.vue";
import { canIlluminate } from "@/illuminator/public/lib/canIlluminate";
import { IconBrush, IconGenerate } from "@/lib/icons";
import { useCampaignStore } from "@/stores/campaign";
import { useEntityImageGeneration } from "@/ai/useEntityImageGeneration";
import { useCutoutGeneration, type CutoutTable } from "@/ai/useCutoutGeneration";
import { currentLoadingQuote } from "@/ai/aiGenerationState";
import { useAiCredits } from "@/composables/ai/useAiCredits";
import { useOutOfCredits } from "@/composables/ai/useOutOfCredits";
import { useProviderConfig } from "@/composables/ai/useProviderConfig";
import { useCampaignProviders } from "@/composables/ai/useCampaignProviders";
import { wholeCredits } from "@edge-shared/credit-math.ts";
import { useSimulacrumConfig } from "@/composables/simulacrum/useSimulacrumConfig";
import { imageHasTransparency } from "@/lib/mediaConvert";
import type { MiniSourceTable } from "@/types/mini.types";

export interface ImageVariant {
  id: string;
  label: string;
}

const {
  modelValue,
  bucket,
  folderPrefix,
  disabled = false,
  aiKind,
  aiContext,
  aiTargetId,
  miniSource,
  variants,
  expectTransparency = false,
  cutoutFrom,
} = defineProps<{
  modelValue: string | null | undefined;
  focalPoint?: { x: number; y: number } | null;
  bucket: BucketId;
  showFocalPoint?: boolean;
  folderPrefix?: string;
  disabled?: boolean;
  variants?: ReadonlyArray<ImageVariant>;
  activeVariantId?: string;
  /** Image-job kind (npc_portrait, monster, item, …). Enables the "Generate with AI" button. */
  aiKind?: string;
  /** Entity facts the AI authors a prompt from. Button only shows when both aiKind + aiContext are set. */
  aiContext?: string;
  /** Source entity id — recorded on the Gallery row so generated art links back to its entity. */
  aiTargetId?: string | null;
  /** Enables the "Mini" entry point into the Simulacrum forge wizard for this portrait. */
  miniSource?: { table: MiniSourceTable; id: string };
  /** Cutout slots (#917 story 2) warn when the uploaded image has no
   *  transparent background — it would print as a plain rectangle. */
  expectTransparency?: boolean;
  /** Enables "Cut out from picture" (#917 story 5) — the parent sets this only
   *  on its own Cutout tab, for an entity kind/id `generate-cutout` supports.
   *  `hasPicture` disables the button (with a tooltip) until there's a
   *  picture to generate the cutout from. */
  cutoutFrom?: { table: CutoutTable; id: string; hasPicture: boolean };
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "update:focalPoint", value: { x: number; y: number } | null): void;
  (e: "update:activeVariantId", value: string): void;
}>();

const variantOptions = computed(() => (variants ?? []).map((v) => ({ value: v.id, label: v.label })));

// null = no check has resolved yet, or the check couldn't run (see
// imageHasTransparency's own doc) — both read as "no warning".
const hasTransparency = ref<boolean | null>(null);

watch(
  () => modelValue,
  async (url) => {
    if (!expectTransparency || !url) {
      hasTransparency.value = null;
      return;
    }
    const checkedUrl = url;
    const result = await imageHasTransparency(checkedUrl);
    // The url may have changed while the check was in flight — a stale
    // result must not overwrite whatever the current url's own check finds.
    if (checkedUrl === modelValue) hasTransparency.value = result;
  },
  { immediate: true },
);

const campaign = useCampaignStore();
const { isGenerating, error, generate } = useEntityImageGeneration(bucket, () => folderPrefix);

// Entity portraits (generate-entity-image) run on the campaign's resolved image provider at 1024×1536 (portrait → 1.5× cost).
const { costOf } = useAiCredits();
const { requireCredits } = useOutOfCredits();
const { imageMultiplierFor } = useProviderConfig();
const { imageCredits } = useCampaignProviders();
const imageCost = computed(
  () => imageCredits(costOf("entity_image", { size: "1024x1536" })),
);

const showAiButton = computed(
  () => !!aiKind && !!aiContext?.trim() && !disabled && campaign.isAiEnabled,
);

const illuminateOpen = ref(false);
const illuminable = computed(() => {
  const url = modelValue || null;
  return canIlluminate(url) ? url : null;
});
// A bake is stored under the editor's own id (`{userId}/ill-…`), so canonical art (`srd/`) is never illuminated
// here: the library's picture would then live in one account's folder, and break when that account changes.
const showIlluminateButton = computed(() => !!illuminable.value && !disabled && folderPrefix !== "srd");

function onIlluminated(url: string) {
  illuminateOpen.value = false;
  emit("update:modelValue", url);
}

const refineOpen = ref(false);
const showRefineButton = computed(
  () => !!aiKind && !!modelValue && !disabled && campaign.isAiEnabled && !expectTransparency && !cutoutFrom,
);

const router = useRouter();
const { isVisible: simulacrumVisible } = useSimulacrumConfig();
const showMiniButton = computed(
  () => !!miniSource && !!modelValue && simulacrumVisible.value && !disabled && campaign.isAiEnabled,
);

function goToMiniForge() {
  if (!miniSource) return;
  router.push({ path: "/minis/forge", query: { source: miniSource.table, id: miniSource.id } });
}

// Cutout generation (#917 story 5) — always OpenAI at the same portrait size
// as an entity image (generate-cutout is platform-keys-only, like Simulacrum).
const { isGenerating: isCutoutGenerating, error: cutoutError, generate: generateCutout } = useCutoutGeneration();
// Pinned to OpenAI: mirrors generate-cutout, which ignores the campaign's image pick.
const cutoutCost = computed(
  () => wholeCredits(costOf("entity_cutout", { size: "1024x1536" }) * imageMultiplierFor("openai")),
);
const showCutoutButton = computed(() => !!cutoutFrom && !disabled && campaign.isAiEnabled);
const cutoutDisabled = computed(() => isCutoutGenerating.value || disabled || !cutoutFrom?.hasPicture);

async function runCutoutGenerate() {
  if (!cutoutFrom) return;
  if (!(await requireCredits(cutoutCost.value))) return;
  const url = await generateCutout({ table: cutoutFrom.table, id: cutoutFrom.id, bucket });
  if (url) emit("update:modelValue", url);
}

async function runGenerate() {
  if (!aiKind || !aiContext?.trim()) return;
  if (!(await requireCredits(imageCost.value))) return;
  const url = await generate({ kind: aiKind, context: aiContext, targetId: aiTargetId ?? null });
  if (url) {
    emit("update:modelValue", url);
    // New art has no curated focal point yet — default to dead-center.
    emit("update:focalPoint", { x: 50, y: 50 });
  }
}
</script>
