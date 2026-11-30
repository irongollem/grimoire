<template>
  <HearthQuietNote v-if="tableUi.playingAs" title="Your notes">
    A player's own notes are private to them.
  </HearthQuietNote>
  <HearthNotesList v-else />
</template>

<script setup lang="ts">
import HearthNotesList from "./HearthNotesList.vue";
import HearthQuietNote from "./HearthQuietNote.vue";
import { useTableUiStore } from "@/aiTable/public/table";

/**
 * While the DM plays a character the player's notes cannot be shown (they are private to the
 * player), and the list reads user-scoped queries that would answer as the DM,
 * so the list is not mounted at all.
 */
const tableUi = useTableUiStore();
</script>
