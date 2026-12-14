<template>
  <!-- A player who has yet to roll their own initiative. Only one who can (seated, online, no AI stand-in)
       is waited for; the DM can type or roll for anyone in the INIT field beside it. -->
  <span v-if="visible" class="roll-status">
    <span class="roll-chip">Waiting for roll</span>
    <span v-if="playerName" class="roll-player">{{ playerName }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { liveState } from "@/composables/encounters/useEncounterLive";
import { useHeroesWhoRoll } from "@/composables/encounters/useHeroesWhoRoll";
import { useParty } from "@/composables/party/useParty";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

const { combatant } = defineProps<{ combatant: RunCombatant }>();

const store = useEncounterRunStore();
const { data: party } = useParty();

// In a fight no player can see nobody can roll, so "waiting" would be a claim about players who haven't been asked.
const live = computed(
  () => liveState.value?.is_running === true && liveState.value.encounter_id === store.encounterId,
);

const heroesWhoRoll = useHeroesWhoRoll();
const visible = computed(
  () =>
    live.value &&
    combatant.type === "player" &&
    !!combatant.party_member_id &&
    combatant.initiative === null &&
    heroesWhoRoll.value?.has(combatant.party_member_id) === true,
);
const playerName = computed(
  () => party.value?.find((m) => m.id === combatant.party_member_id)?.player_name ?? null,
);
</script>

<style scoped>
@reference "@/assets/main.css";

.roll-status {
  @apply inline-flex items-center gap-1.5 text-caption;
}
.roll-chip {
  @apply rounded px-1.5 py-0.5 font-semibold border bg-tone-caution/10 text-ink-caution border-tone-caution/30;
}
.roll-player { @apply text-muted-foreground; }
</style>
