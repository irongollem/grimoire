<template>
  <span hidden />
</template>

<script setup lang="ts">
/** Holds a player's search reads, so that none of them runs before there is something to look for. Draws nothing. */
import { toRef, watchEffect } from "vue";
import { usePlayerLookupReads, type PlayerRecords } from "@/composables/search/usePlayerLookupReads";

const { query } = defineProps<{ query: string }>();
const emit = defineEmits<{ read: [records: PlayerRecords] }>();

const records = usePlayerLookupReads(toRef(() => query));
watchEffect(() => emit("read", records.value));
</script>
