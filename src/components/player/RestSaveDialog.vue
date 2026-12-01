<template>
  <AppModal :open="open" size="sm" @close="emit('close')">
    <ModalHeader :title="title" :icon="icon ?? IconMoon" tone="primary" />
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
      <EffectPromptList :prompts="prompts" :results="results" :rolling="rolling" @roll="(p) => emit('roll', p)" />
    </div>
    <div class="flex shrink-0 justify-end px-5 pb-5">
      <AppButton variant="primary" size="sm" label="Done" @click="emit('close')" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import type { Component } from "vue";
import { IconMoon } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import EffectPromptList from "@/components/player/EffectPromptList.vue";
import type { EffectPrompt } from "@/rules/effectPrompts";

/** The saves a rest just took calls for, in a dialog (the list itself is `EffectPromptList`, which a turn shows inline). */
const { open, prompts, results, rolling = false, title = "This rest calls for a save", icon } = defineProps<{
  open: boolean;
  prompts: readonly EffectPrompt[];
  /** What each prompt rolled, by its key. */
  results: Readonly<Record<string, { total: number; passed: boolean }>>;
  rolling?: boolean;
  title?: string;
  icon?: Component;
}>();
const emit = defineEmits<{ close: []; roll: [prompt: EffectPrompt] }>();
</script>
