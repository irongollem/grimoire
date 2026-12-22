<template>
  <AtlasScreen />
</template>

<script setup lang="ts">
import AtlasScreen from "@/components/locations/atlas/AtlasScreen.vue";
import { useWindowSharing } from "@/mapwright/public/useWindowSharing";

// The DM's Atlas is where players' pictures of shared windows are drawn.
useWindowSharing();
</script>
