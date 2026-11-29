<template>
  <WizardStepCard title="Choose Class Skills">
    <p class="text-body text-muted-foreground">
      A first class gives its skills.
      Choose {{ count }} of {{ listIsAny ? "any skill" : "the class's list" }}
      <span class="text-foreground">({{ modelValue.length }} of {{ count }} chosen)</span>.
    </p>
    <div class="grid grid-cols-2 gap-x-4 gap-y-1.5" data-testid="skill-options">
      <AppCheckbox
        v-for="option in options"
        :key="option.key"
        :model-value="modelValue.includes(option.key)"
        :label="option.label"
        :disabled="!modelValue.includes(option.key) && modelValue.length >= count"
        @update:model-value="toggle(option.key)"
      />
    </div>
  </WizardStepCard>
</template>

<script setup lang="ts">
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import WizardStepCard from "@/components/common/wizard/WizardStepCard.vue";
import type { SkillKey } from "@/types/party.types";

const { modelValue, count } = defineProps<{
  /** The skills the player may pick from (already without those the character holds). */
  options: { key: SkillKey; label: string }[];
  /** How many the class lets the character choose. */
  count: number;
  /** True when the class names no list, so every skill is offered. */
  listIsAny: boolean;
  modelValue: SkillKey[];
}>();

const emit = defineEmits<{ "update:modelValue": [value: SkillKey[]] }>();

function toggle(key: SkillKey) {
  if (modelValue.includes(key)) emit("update:modelValue", modelValue.filter((k) => k !== key));
  else if (modelValue.length < count) emit("update:modelValue", [...modelValue, key]);
}
</script>
