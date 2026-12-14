<template>
  <div class="flex flex-col gap-4 pb-4">
    <!-- The narrow bar has no Look up button of its own, so this is its way in (#1437). -->
    <AppButton variant="outline" size="md" block :icon="IconSearch" label="Look up" data-testid="runner-lookup" @click="lookup.openPanel()" />

    <RunnerDmTools
      :selected-trap-id="selectedTrapId"
      @update:selected-trap-id="emit('update:selectedTrapId', $event)"
    />

    <RunnerSpawnPanel />

    <DmNoteBox type="encounter" :id="encounterId" :label="store.encounterName" />
  </div>
</template>

<script setup lang="ts">
/**
 * What the runner keeps off the main page so the list or the map can have the room: events + hazards + traps,
 * spawning, and the DM's note on the encounter, the same on every layout. Lair, legendary and surprise mechanics
 * are a strip in the bar, and Autopilot is in More. Its sheet is `play/PlayToolsSheet.vue`.
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import { IconSearch } from "@/lib/icons";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useLookupUiStore } from "@/stores/ui/lookup";
import RunnerDmTools from "./RunnerDmTools.vue";
import RunnerSpawnPanel from "./RunnerSpawnPanel.vue";

defineProps<{
  encounterId: string;
  selectedTrapId: string | null;
}>();
const emit = defineEmits<{ "update:selectedTrapId": [id: string | null] }>();

const store = useEncounterRunStore();
const lookup = useLookupUiStore();
</script>
