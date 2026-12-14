<template>
  <section class="hearth-band torn" aria-label="Session in progress">
    <p class="flex min-w-0 flex-1 items-center gap-2 text-body font-semibold" role="status">
      <span class="hearth-live-dot" aria-hidden="true" />
      <span class="min-w-0" :class="turnText ? undefined : 'truncate'">{{ turnText ?? name }}</span>
    </p>
    <AppButton v-if="inFight" variant="primary" size="md" :to="{ name: 'player-encounter' }" label="Join the fight" class="shrink-0 pointer-coarse:min-h-11" />
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useNeedsInitiativeRoll } from "@/composables/encounters/useNeedsInitiativeRoll";
import { liveState } from "@/composables/encounters/useEncounterLive";
import { sessionLabel } from "@/lib/sessions/sessionLabel";
import { combatTurnLine } from "@/lib/hearth/turnLine";

/**
 * One oxblood line across the top of the table layout (#1437 y2): the session is
 * running. With the character in a fight it says where they stand (roll for
 * initiative, their turn, their turn next, or who they are waiting on) and
 * otherwise the session's name. Joining the fight is the one action: the encounter has its own page. How long
 * the session has run is the layout's live chip's to say.
 */
const { memberId, number, title } = defineProps<{
  memberId: string | null;
  /** The session's own number and title, when the DM gave it either. */
  number: number | null;
  title: string | null;
}>();

// Read the shared state, never subscribe again: the channel is module-level and
// PlayerLayout keeps it open, so a second subscriber's unmount (this banner
// leaves when the session ends) would close the layout's channel with it.

// The running row is the evening's own record since #1437 t8 (Start attaches to the plan), so its number and
// title are the evening's; an unnamed one is just the plain fact.
const name = computed(() => (number !== null || title ? sessionLabel({ number, title }) : "The session is underway"));

const needsRoll = useNeedsInitiativeRoll(() => liveState.value?.combatants_live, () => memberId);
const line = computed(() => combatTurnLine(liveState.value, memberId));
const inFight = computed(() => line.value !== null);
const turnText = computed(() => {
  if (!line.value || line.value.status === "absent") return null;
  const { round, status, afterName } = line.value;
  // A hero still without initiative is asked for it in any round (#1437).
  if (needsRoll.value) return `Round ${round}: roll for initiative`;
  // Nobody is named who the player may not know of (`combatTurnLine`).
  if (status === "waiting") return `Round ${round} · ${afterName ? `you're up after ${afterName}` : "waiting for your turn"}`;
  return `Round ${round}: ${status === "your-turn" ? "it's your turn" : "your turn is next"}`;
});
</script>

<style scoped>
/* Oxblood fill with the classic themes' gilt as fallback, and the foreground
   that goes with each. */
.hearth-band {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem 0.5rem 1rem;
  border-radius: var(--radius-lg, 0.5rem);
  background: var(--live, var(--primary));
  color: var(--live-foreground, var(--primary-foreground));
  box-shadow: inset 0 0 0 1px var(--live-edge, transparent), 0 1px 0 rgb(43 32 25 / 0.2);
}

/* In Vellum the band is torn paper like every other panel: the torn layer
   (vellum.css) paints the oxblood, so the box itself steps aside. Not
   :global(): Vue compiles `:global(x) .y` to the bare `x`, which would set
   --torn-fill on :root and paint every torn card oxblood. */
:root[data-theme^="vellum"] .hearth-band {
  --torn-fill: var(--live);
  --torn-edge: var(--live-edge);
  background: transparent;
  box-shadow: none;
}

/* Still, not pulsing: Vellum's rule is that nothing scales, pulses or glows. */
.hearth-live-dot {
  width: 0.5rem;
  height: 0.5rem;
  flex-shrink: 0;
  border-radius: 9999px;
  background: currentColor;
}
</style>
