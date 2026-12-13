<template>
  <AppButton
    :variant="used ? 'outline' : 'tinted'"
    :tone="used ? undefined : 'success'"
    :active="used"
    size="sm"
    :aria-label="used ? `${label} used` : label"
    :aria-pressed="used"
    :tooltip="used ? `${label} used. Click to take it back` : `Click to mark the ${label.toLowerCase()} used`"
    @click="emit('toggle')"
  >
    <span :class="used ? 'line-through opacity-60' : ''">{{ used ? `${label} used` : label }}</span>
  </AppButton>
</template>

<script setup lang="ts">
/** One of a turn's spendable things (Action, Bonus action, Reaction): a pressed outline button once used, a click flips it. */
import AppButton from "@/components/common/controls/AppButton.vue";

const { label, used } = defineProps<{ label: string; used: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>
