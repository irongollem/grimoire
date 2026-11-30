<template>
  <div v-if="reasons.length > 0 || offers.length > 0" class="space-y-2">
    <ul v-if="reasons.length > 0" class="space-y-0.5" aria-label="Why this roll is as it is">
      <li v-for="reason in reasons" :key="reason" class="text-caption text-muted-foreground">
        {{ reason }}
      </li>
    </ul>
    <div v-if="offers.length > 0" class="space-y-1.5">
      <p class="text-eyebrow text-muted-foreground">Does it apply?</p>
      <AppCheckbox
        v-for="offer in offers"
        :key="offer.id"
        v-model="accepted"
        :value="offer.id"
        :label="offer.label"
        label-role="caption"
        align="start"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * What a roll prompt says about the roll before it is made: why it is as it
 * is (reasons) and what it may take if the player says so (offers, as ticks).
 * Shared by the physical-dice prompt and the small digital one, so the two
 * cannot word it differently. The ticked offer ids are the model.
 */
import type { RollOffer } from "@/lib/dice/diceRules";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";

defineProps<{
  reasons: readonly string[];
  offers: readonly RollOffer[];
}>();

const accepted = defineModel<string[]>("accepted", { required: true });
</script>
