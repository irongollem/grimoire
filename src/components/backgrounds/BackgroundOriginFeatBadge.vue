<template>
  <div v-if="originFeat || unresolved" class="rounded-lg border border-primary/30 bg-primary/5 overflow-hidden">
    <div class="px-3 py-2 border-b border-primary/20 bg-primary/10 flex items-center gap-2">
      <span class="text-label-lg font-semibold text-primary">Origin Feat</span>
      <span class="text-eyebrow text-primary/60">2024 PHB</span>
    </div>
    <div class="p-4 flex flex-col gap-2">
      <template v-if="originFeat">
        <div v-if="feature" class="flex items-center gap-2 flex-wrap">
          <RouterLink
            :to="`/features/${feature.id}`"
            class="text-heading-sm font-bold text-primary hover:underline"
          >{{ feature.name }}</RouterLink>
          <span
            v-if="originFeat.variant"
            class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
          >{{ originFeat.variant }}</span>
        </div>
        <!-- The feat's own text: what the feat does is the row's, never a second copy on the background. -->
        <RichTextViewer v-if="feature?.description" :content="feature.description" />
        <p v-if="allFeats && !feature" class="text-caption text-ink-caution italic">
          {{ unresolvedOriginFeatMessage() }}
        </p>
      </template>
      <!-- A grant the migration or an adoption cleared: the feat it named. -->
      <p v-else-if="unresolved" class="text-caption text-ink-caution italic">
        {{ clearedOriginFeatMessage(unresolved) }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import { useAllFeats } from "@/composables/rules/useFeatures";
import { clearedOriginFeatMessage, resolveOriginFeat, unresolvedOriginFeatMessage } from "@/rules/backgroundAsi";
import type { BackgroundOriginFeat } from "@/types/background.types";

const props = defineProps<{
  originFeat: BackgroundOriginFeat | null;
  /** The feat the background named before its grant was cleared, if it was. */
  unresolved?: string | null;
}>();

const { data: allFeats } = useAllFeats();
const feature = computed(() => resolveOriginFeat(props.originFeat, allFeats.value ?? [])?.feature ?? null);
</script>
