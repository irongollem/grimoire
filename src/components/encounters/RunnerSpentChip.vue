<template>
  <AppButton
    :variant="used ? 'ghost' : 'tinted'"
    :tone="used ? undefined : 'success'"
    size="sm"
    :label="label"
    :aria-pressed="used"
    :class="used ? 'line-through opacity-60' : ''"
    :tooltip="used ? `${label} spent. Click to take it back` : `Click to mark the ${label.toLowerCase()} spent`"
    @click="emit('toggle')"
  />
</template>

<script setup lang="ts">
/** One of a turn's spendable things (Action, Bonus action, Reaction): struck through once spent, a click flips it. */
import AppButton from "@/components/common/controls/AppButton.vue";

const { label, used } = defineProps<{ label: string; used: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>
