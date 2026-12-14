<template>
  <div class="flex flex-col gap-1.5">
    <!-- One line: the amount and its three buttons share the width, so a narrow card never drops Dmg to a second row. -->
    <div class="grid grid-cols-[4.5rem_repeat(3,minmax(0,1fr))] items-center gap-1.5">
      <AppInput
        v-model.number="quickAmount"
        type="number"
        min="0"
        inputmode="numeric"
        :size="size"
        align="center"
        :block="false"
        class="w-full min-w-0 font-bold"
        placeholder="Amount"
        aria-label="Amount"
        @keydown.enter="quickDamage"
      />
      <AppButton variant="tinted" tone="danger" emphasis="outline" :size="size" block label="Dmg" @click="quickDamage" />
      <AppButton variant="tinted" tone="success" emphasis="outline" :size="size" block label="Heal" @click="quickHeal" />
      <AppButton variant="tinted" tone="info" emphasis="outline" :size="size" block label="+Temp" @click="quickTemp" />
    </div>
    <AppCheckbox v-if="canCrit" v-model="quickCritical" size="sm" label="Critical hit" label-role="caption" />
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { useRunnerCombatant } from "@/composables/encounters/useRunnerCombatant";
import type { RunCombatant } from "@/types/encounter.types";

/**
 * Damage, heal or temp HP from one typed amount. It closes nothing: a hit leaves
 * the amount cleared (and flashes the HP box) and the panel it sits in stays.
 * The composable empties the amount when `combatant.instance_id` changes, so a
 * number typed for one creature never lands on the next one shown here.
 */
const { combatant, size = "xs" } = defineProps<{
  combatant: RunCombatant;
  size?: "xs" | "md";
}>();

const { quickAmount, quickCritical, canCrit, quickDamage, quickHeal, quickTemp } = useRunnerCombatant(() => combatant);
</script>
