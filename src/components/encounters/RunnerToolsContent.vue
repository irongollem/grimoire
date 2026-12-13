<template>
  <div class="flex flex-col gap-4 pb-4">
    <!-- The classic runner has this in its top bar; here it is the phone's and the Play screen's (#1021 row 5a). -->
    <div>
      <AppCheckbox v-model="autopilot" label="Autopilot" data-testid="runner-autopilot" />
      <p class="mt-1 text-caption text-muted-foreground">Plays every creature's turn for you and passes it on. Stops at a player's turn.</p>
    </div>

    <!-- The phone's runner covers the top bar, so this is its way into Look up (#1437). -->
    <AppButton variant="outline" size="md" block :icon="IconSearch" label="Look up" data-testid="runner-lookup" @click="lookup.openPanel()" />

    <RunnerBossMechanics v-if="withBoss" />

    <RunnerDmTools
      layout="stack"
      :selected-trap-id="selectedTrapId"
      @update:selected-trap-id="emit('update:selectedTrapId', $event)"
    />

    <RunnerSpawnPanel />

    <DmNoteBox type="encounter" :id="encounterId" :label="store.encounterName" />
  </div>
</template>

<script setup lang="ts">
/**
 * What the runner keeps off the main page so the list (phone) or the map (Play) can have the
 * room: lair and legendary mechanics, events + hazards + traps, spawning, and the DM's
 * note on the encounter. The phone's bottom sheet and the Play screen's side sheet both wrap it.
 */
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import { IconSearch } from "@/lib/icons";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useLookupUiStore } from "@/stores/ui/lookup";
import RunnerBossMechanics from "./RunnerBossMechanics.vue";
import RunnerDmTools from "./RunnerDmTools.vue";
import RunnerSpawnPanel from "./RunnerSpawnPanel.vue";

defineProps<{
  encounterId: string;
  selectedTrapId: string | null;
  /** The phone shows boss mechanics above its list; the Play screen has no list to put them over. */
  withBoss?: boolean;
}>();
const emit = defineEmits<{ "update:selectedTrapId": [id: string | null] }>();

const store = useEncounterRunStore();
const autopilot = useRunnerAutopilot();
const lookup = useLookupUiStore();
</script>
