<template>
  <AppButton variant="subtle" fill="muted" size="md" class="group hover:border-tone-caution/50" :active="active">
    <IconLightning class="h-3.5 w-3.5 text-muted-foreground group-hover:text-ink-caution transition-colors" />
    <slot />
  </AppButton>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconLightning } from "@/lib/icons";

/** A damage button's chrome; the dice and type are its content. A click falls through to the caller. */
const { active = false } = defineProps<{ active?: boolean }>();
</script>
