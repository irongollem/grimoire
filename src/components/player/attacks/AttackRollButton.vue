<template>
  <AppButton
    v-roll-mode="(mode: RollMode | null) => emit('roll', mode)"
    variant="subtle"
    fill="muted"
    :size="size"
    class="group disabled:hover:border-border disabled:hover:bg-transparent"
    :disabled="disabled"
    :tooltip="tooltip"
  >
    <component :is="icon" :class="iconClass" />
    <span class="text-label-lg text-foreground">{{ label }}</span>
    <span class="text-label-lg" :class="shown.total >= 0 ? 'text-elven-green' : 'text-destructive'">
      {{ signedNum(shown.total) }}
    </span>
    <span v-if="shown.badge" class="text-label text-ink-caution">{{ shown.badge }}</span>
    <slot />
  </AppButton>
</template>

<script setup lang="ts">
import type { Component } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconSword } from "@/lib/icons";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import { signedNum } from "@/rules/weaponAttack";

/** A to-hit button: the number it rolls, "Adv" or "Dis", and the reason as its tooltip. Long-press or right-click picks the mode. */
const {
  shown,
  tooltip,
  label = "Attack",
  icon = IconSword,
  iconClass = "h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors",
  size = "md",
  disabled = false,
} = defineProps<{
  shown: { total: number; badge?: string | null };
  tooltip: string | undefined;
  label?: string;
  icon?: Component;
  iconClass?: string;
  size?: "sm" | "md";
  disabled?: boolean;
}>();
const emit = defineEmits<{ roll: [mode: RollMode | null] }>();
</script>
