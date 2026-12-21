<template>
  <!-- Fragment: the caller's row wraps these beside its own controls (design 13, frames 04 and 12). -->
  <AppButton v-if="art.replaceable.value" variant="outline" size="sm" :icon="IconImage" :label="changeLabel" @click="art.libraryOpen.value = true" />
  <AppButton
    v-if="art.replaceable.value"
    variant="outline"
    size="sm"
    :icon="IconUpload"
    label="Upload"
    :loading="art.isUploading.value"
    @click="art.chooseFile()"
  />
  <AppButton
    v-if="art.replaceable.value && art.canGenerate.value"
    variant="outline"
    size="sm"
    :icon="IconGenerate"
    label="Generate"
    :loading="art.isGenerating.value"
    @click="art.generate()"
  />
  <div v-if="(art.replaceable.value && art.canGenerate.value) || art.uploadError.value" class="flex basis-full flex-col gap-1">
    <GenerationCostBadge v-if="art.canGenerate.value && !art.isGenerating.value" :credits="art.cost.value" :show-balance="false" />
    <p v-if="art.isGenerating.value" class="text-caption italic text-muted-foreground">{{ currentLoadingQuote }}</p>
    <p v-if="art.generateError.value || art.uploadError.value" class="text-caption text-destructive">
      {{ art.generateError.value || art.uploadError.value }}
    </p>
  </div>
</template>

<script setup lang="ts">
/**
 * Change (from the art library), Upload and Generate for a place's picture: the opened picture and the writing card.
 * None of them on a place with a Book Nook, which shows the nook and not the picture they would replace.
 */
import { currentLoadingQuote } from "@/ai/aiGenerationState";
import GenerationCostBadge from "@/components/common/ai/GenerationCostBadge.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { PlaceArt } from "@/composables/locations/usePlaceArt";
import { IconGenerate, IconImage, IconUpload } from "@/lib/icons";

const { art, changeLabel = "Change" } = defineProps<{ art: PlaceArt; changeLabel?: string }>();
</script>
