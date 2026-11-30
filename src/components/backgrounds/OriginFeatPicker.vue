<template>
  <div class="flex flex-col gap-2 rounded-lg border border-border bg-card/50 px-4 py-3">
    <span class="text-label-lg font-semibold text-muted-foreground">Origin feat <span class="font-normal text-muted-foreground/60">(2024 PHB: optional)</span></span>
    <!-- A grant the migration or an adoption cleared: the feat it named, to pick again. A pick clears it. -->
    <p
      v-if="unresolved && !modelValue"
      class="text-caption text-ink-caution italic"
      data-testid="origin-feat-unresolved"
    >{{ clearedOriginFeatMessage(unresolved) }}</p>
    <EntityCombobox
      :model-value="modelValue?.feature_id ?? ''"
      :options="options"
      :selected-label="selectedName"
      placeholder="Search origin feats…"
      @update:model-value="pick"
    />
    <label v-if="modelValue" class="flex flex-col gap-1">
      <span class="text-label-lg font-semibold text-muted-foreground">Variant <span class="font-normal text-muted-foreground/60">(a class for Magic Initiate, a skill for Skilled, …)</span></span>
      <AppInput
        :model-value="modelValue.variant ?? ''"
        size="body"
        placeholder="Variant (optional)"
        @update:model-value="(v) => emit('update:modelValue', { ...modelValue!, variant: String(v).trim() || null })"
      />
    </label>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { useAllFeats } from "@/composables/rules/useFeatures";
import { clearedOriginFeatMessage, originFeatOptions } from "@/rules/backgroundAsi";
import type { BackgroundOriginFeat } from "@/types/background.types";
import type { RulesetKey } from "@/types/ruleset.types";

const props = defineProps<{
  modelValue: BackgroundOriginFeat | null;
  /** The background's edition: only its origin feats are offered. */
  ruleset: RulesetKey | null;
  /** The feat the background named before its grant was cleared, if it was. */
  unresolved?: string | null;
}>();

const emit = defineEmits<{ "update:modelValue": [value: BackgroundOriginFeat | null] }>();

const { data: allFeats } = useAllFeats();
const options = computed(() => originFeatOptions(allFeats.value ?? [], props.ruleset));
const selectedName = computed(() => (allFeats.value ?? []).find((f) => f.id === props.modelValue?.feature_id)?.name ?? null);

/** A different feat starts with no variant: the old one was a choice within the old feat. */
function pick(id: string) {
  if (!id) return emit("update:modelValue", null);
  if (id === props.modelValue?.feature_id) return;
  emit("update:modelValue", { feature_id: id, variant: null });
}
</script>
