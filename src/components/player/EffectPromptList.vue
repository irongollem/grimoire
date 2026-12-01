<template>
  <ul class="space-y-3">
    <li v-for="prompt in prompts" :key="prompt.key" class="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3" data-testid="effect-prompt">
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
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { SAVE_STATS } from "@/rules/characterCreation";
import type { EffectPrompt } from "@/rules/effectPrompts";

/**
 * The saves a rest or a turn calls for (`effectPrompts`), each with a Roll button the owner wires to the creature's own save roll,
 * so its modifiers and modes apply. A failure's consequences are told, not applied: what they change is the table's call.
 */
const { prompts, results, rolling = false } = defineProps<{
  prompts: readonly EffectPrompt[];
  /** What each prompt rolled, by its key. */
  results: Readonly<Record<string, { total: number; passed: boolean }>>;
  rolling?: boolean;
}>();
const emit = defineEmits<{ roll: [prompt: EffectPrompt] }>();

function saveName(prompt: EffectPrompt): string {
  const stat = SAVE_STATS.find((s) => s.key === prompt.ability);
  return `${stat === undefined ? prompt.ability : stat.label} save, DC ${prompt.dc}, from ${prompt.from}`;
}
const failText = (prompt: EffectPrompt): string => prompt.onFail.map(describePassive).join("; ");
const resultOf = (prompt: EffectPrompt) => (Object.hasOwn(results, prompt.key) ? results[prompt.key] : undefined);
</script>
