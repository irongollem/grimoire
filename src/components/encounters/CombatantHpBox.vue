<template>
  <div class="hp-box" :data-size="size">
    <AppButton
      variant="outline"
      :size="buttons"
      :icon="IconMinus"
      aria-label="Lose 1 HP"
      @click.stop="handleAdjustHp(-1)"
    />
    <AppInput
      :model-value="String(displayHp)"
      :model-modifiers="{ lazy: true }"
      type="number"
      tone="filled"
      :size="field"
      align="center"
      :block="false"
      :class="small ? 'w-12 font-bold' : 'w-20 font-bold'"
      min="0"
      :max="displayMaxHp"
      inputmode="numeric"
      aria-label="Current HP"
      @update:model-value="(v) => handleSetHp(v)"
    />
    <span class="text-muted-foreground" aria-hidden="true">/</span>
    <AppInput
      :model-value="String(displayMaxHp)"
      :model-modifiers="{ lazy: true }"
      type="number"
      :tone="small ? 'bare' : 'filled'"
      :size="small ? 'xs' : 'sm'"
      align="center"
      :block="false"
      :class="small ? 'w-11 text-muted-foreground font-normal' : 'w-16'"
      min="1"
      inputmode="numeric"
      aria-label="Max HP"
      title="Max HP for this fight only"
      @update:model-value="(v) => handleSetMaxHp(Number(v))"
    />
    <!-- Always in the box, empty without temp HP, so every box's controls line up. -->
    <span
      class="hp-temp"
      data-testid="temp-hp"
      :title="displayTempHp ? `${displayTempHp} temporary hit points` : undefined"
    >{{ displayTempHp ? `+${displayTempHp}` : "" }}</span>
    <AppButton
      variant="outline"
      :size="buttons"
      :icon="IconAdd"
      aria-label="Gain 1 HP"
      @click.stop="handleAdjustHp(1)"
    />
    <span
      v-if="flashInfo"
      :key="flashInfo.id"
      class="damage-flash"
      data-testid="hp-flash"
      :class="flashInfo.delta < 0 ? 'is-damage' : 'is-heal'"
      @animationend="clearFlash"
    >{{ flashInfo.delta > 0 ? "+" : "" }}{{ flashInfo.delta }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconAdd, IconMinus } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { useRunnerCombatant } from "@/composables/encounters/useRunnerCombatant";
import type { RunCombatant } from "@/types/encounter.types";

/**
 * A combatant's hit points as one control: type the current value, tap -1/+1,
 * set this fight's maximum. `xs` is the dense row; `md` the card and the phone
 * sheet. A max-HP edit changes this fight's number only (a character's sheet is
 * not touched), which is what `handleSetMaxHp` does.
 */
const { combatant, size = "md" } = defineProps<{
  combatant: RunCombatant;
  size?: "xs" | "md";
}>();

const { displayHp, displayMaxHp, displayTempHp, flashInfo, clearFlash, handleAdjustHp, handleSetHp, handleSetMaxHp } =
  useRunnerCombatant(() => combatant);

const small = computed(() => size === "xs");
const buttons = computed(() => (small.value ? "icon-xs" : "icon-sm"));
const field = computed(() => (small.value ? "xs" : "md"));
</script>

<style scoped>
@reference "@/assets/main.css";

.hp-box {
  @apply relative inline-flex items-center gap-1;
}

.hp-temp {
  @apply min-w-6 text-center text-label text-ink-info;
}

@keyframes damage-flash {
  0%   { opacity: 1; transform: translateX(-50%) translateY(0); }
  70%  { opacity: 1; transform: translateX(-50%) translateY(-0.25rem); }
  100% { opacity: 0; transform: translateX(-50%) translateY(-0.625rem); }
}

.damage-flash {
  position: absolute;
  top: -0.25rem;
  left: 50%;
  transform: translateX(-50%);
  font-family: var(--font-cinzel);
  font-size: 0.9rem;
  font-weight: 800;
  pointer-events: none;
  animation: damage-flash 2.5s ease-in forwards;
  z-index: 10;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
  white-space: nowrap;
}
.damage-flash.is-damage { @apply text-destructive; }
.damage-flash.is-heal   { @apply text-ink-success; }
</style>
