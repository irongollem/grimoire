<template>
  <AppModal :open="open" size="sm" @close="emit('close')">
    <ModalHeader title="This rest calls for a save" :icon="IconMoon" tone="primary" />
    <ul class="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
      <li v-for="prompt in prompts" :key="prompt.key" class="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3">
        <p class="text-body font-semibold">{{ saveName(prompt) }}</p>
        <p v-if="prompt.onFail.length" class="text-caption text-muted-foreground">On a failure: {{ failText(prompt) }}</p>
        <div class="flex items-center gap-2">
          <AppButton variant="subtle" size="sm" label="Roll" :disabled="rolling" @click="emit('roll', prompt)" />
          <p v-if="resultOf(prompt)" class="text-label-lg font-semibold" :class="resultOf(prompt)?.passed ? 'text-ink-success' : 'text-destructive'">
            {{ resultOf(prompt)?.total }}: {{ resultOf(prompt)?.passed ? "Passed" : "Failed" }}
          </p>
        </div>
      </li>
    </ul>
    <div class="flex shrink-0 justify-end px-5 pb-5">
      <AppButton variant="primary" size="sm" label="Done" @click="emit('close')" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { IconMoon } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { SAVE_STATS } from "@/rules/characterCreation";
import type { RestPrompt } from "@/rules/restPrompts";

/**
 * The saves a rest just took calls for (`restPrompts`), each with a Roll button the owner wires to the character's own save roll,
 * so its modifiers and modes apply. A failure's consequences are told, not applied: what they change is the table's call.
 */
const { open, prompts, results, rolling = false } = defineProps<{
  open: boolean;
  prompts: readonly RestPrompt[];
  /** What each prompt rolled, by its key. */
  results: Readonly<Record<string, { total: number; passed: boolean }>>;
  rolling?: boolean;
}>();
const emit = defineEmits<{ close: []; roll: [prompt: RestPrompt] }>();

function saveName(prompt: RestPrompt): string {
  const stat = SAVE_STATS.find((s) => s.key === prompt.ability);
  return `${stat === undefined ? prompt.ability : stat.label} save, DC ${prompt.dc}, from ${prompt.from}`;
}
const failText = (prompt: RestPrompt): string => prompt.onFail.map(describePassive).join("; ");
const resultOf = (prompt: RestPrompt) => (Object.hasOwn(results, prompt.key) ? results[prompt.key] : undefined);
</script>
