<template>
  <HearthQuietNote v-if="tableUi.playingAs" title="Session notes">
    Session notes are private to the player.
  </HearthQuietNote>
  <HearthSection v-else title="Session notes">
    <HearthQuickNotePad :started-at="startedAt" />
  </HearthSection>
</template>

<script setup lang="ts">
import HearthQuickNotePad from "./HearthQuickNotePad.vue";
import HearthQuietNote from "./HearthQuietNote.vue";
import HearthSection from "./HearthSection.vue";
import { useTableUiStore } from "@/aiTable/public/table";

/**
 * A jotting pad for this sitting, saving itself into the player's journal. In
 * playing a character nothing is mounted that reads or writes the journal: those rows
 * are the player's own, and a pad would create them under the DM's account.
 */
const { startedAt } = defineProps<{ startedAt: string | null }>();
const tableUi = useTableUiStore();
</script>
