<template>
  <section v-if="prompts.start.length > 0 || prompts.end.length > 0" class="flex flex-col gap-3" aria-label="Saves this turn calls for" data-testid="turn-save-prompts">
    <div v-if="prompts.start.length > 0" class="flex flex-col gap-1.5" data-testid="turn-start-saves">
      <h3 class="text-label-lg font-bold text-foreground">At the start of this turn</h3>
      <EffectPromptList :prompts="prompts.start" :results="results" :rolling="rolling" @roll="(p) => emit('roll', p)" />
    </div>
    <div v-if="prompts.end.length > 0" class="flex flex-col gap-1.5" data-testid="turn-end-saves">
      <h3 class="text-label-lg font-bold text-foreground">At the end of this turn</h3>
      <EffectPromptList :prompts="prompts.end" :results="results" :rolling="rolling" @roll="(p) => emit('roll', p)" />
    </div>
  </section>
</template>

<script setup lang="ts">
import EffectPromptList from "@/components/player/EffectPromptList.vue";
import type { TurnPrompts } from "@/composables/encounters/useEventSaves";
import type { EffectPrompt } from "@/rules/effectPrompts";

/** The saves an active creature owes at the edges of its turn, start first, end after. Nothing when it owes none. */
defineProps<{
  prompts: TurnPrompts;
  results: Readonly<Record<string, { total: number; passed: boolean }>>;
  rolling?: boolean;
}>();
const emit = defineEmits<{ roll: [prompt: EffectPrompt] }>();
</script>
