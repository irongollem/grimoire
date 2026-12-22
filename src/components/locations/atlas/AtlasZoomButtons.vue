<template>
  <!-- Zoom out, zoom in, fit: the one thing every map bar keeps, on the desk's bar and the phone's edge (#1460). -->
  <AppButton variant="subtle" size="icon-sm" :icon="IconMinus" tooltip="Zoom out" @click="emit('zoom', 1 / 1.5)" />
  <AppButton variant="subtle" size="icon-sm" :icon="IconAdd" tooltip="Zoom in" @click="emit('zoom', 1.5)" />
  <AppButton variant="subtle" size="icon-sm" :icon="IconMaximize" tooltip="Fit the map" @click="emit('fit')" />
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconAdd, IconMaximize, IconMinus } from "@/lib/icons";

const emit = defineEmits<{ zoom: [factor: number]; fit: [] }>();
</script>
