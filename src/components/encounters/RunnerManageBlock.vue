<template>
  <section class="mx-3 mt-2 flex shrink-0 flex-col gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-body text-foreground" aria-label="Manage" data-testid="manage-block">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span data-testid="vitals-ac"><b>AC</b> {{ displayAc }}</span>
      <span data-testid="vitals-speed" :title="speed.tip"><b>Speed</b> {{ speed.text }}</span>
      <!-- One group, so Init and Reaction wrap together and share a line. -->
      <div class="flex items-center gap-3">
        <label class="flex items-center gap-1 text-caption text-muted-foreground">
          Init
          <RunnerInitiativeField :combatant="combatant" />
        </label>
        <RunnerSpentChip
          v-if="store.started"
          label="Reaction"
          :used="!!combatant.reactionUsed"
          data-testid="vitals-reaction"
          @toggle="store.toggleReaction(combatant.instance_id)"
        />
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <span :title="hpTip" data-testid="vitals-hp"><CombatantHpBox :combatant="combatant" size="md" /></span>
    </div>

    <CombatantQuickHp :combatant="combatant" size="md" />

    <div v-if="dying" class="flex flex-wrap items-center gap-x-4 gap-y-1" data-testid="death-saves">
      <div class="flex items-center gap-1" role="group" aria-label="Death save successes">
        <span class="text-caption text-muted-foreground">Saved</span>
        <AppButton
          v-for="n in PIPS"
          :key="n"
          variant="tinted"
          tone="success"
          size="xs"
          :active="saves.successes >= n"
          :aria-pressed="saves.successes >= n"
          :aria-label="`Success ${n}`"
          :label="String(n)"
          :data-testid="`save-pip-${n}`"
          @click="tick(n, 'successes')"
        />
      </div>
      <div class="flex items-center gap-1" role="group" aria-label="Death save failures">
        <span class="text-caption text-muted-foreground">Failed</span>
        <AppButton
          v-for="n in PIPS"
          :key="n"
          variant="tinted"
          tone="danger"
          size="xs"
          :active="saves.failures >= n"
          :aria-pressed="saves.failures >= n"
          :aria-label="`Failure ${n}`"
          :label="String(n)"
          :data-testid="`fail-pip-${n}`"
          @click="tick(n, 'failures')"
        />
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <RunnerConditionBadges :combatant="combatant" />
      <CombatantRevealButton v-if="combatant.type === 'monster'" :combatant="combatant" />
      <CombatantSurprisedToggle :combatant="combatant" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import CombatantHpBox from "@/components/encounters/CombatantHpBox.vue";
import CombatantQuickHp from "@/components/encounters/CombatantQuickHp.vue";
import CombatantRevealButton from "@/components/encounters/CombatantRevealButton.vue";
import CombatantSurprisedToggle from "@/components/encounters/CombatantSurprisedToggle.vue";
import RunnerConditionBadges from "@/components/encounters/RunnerConditionBadges.vue";
import RunnerInitiativeField from "@/components/encounters/RunnerInitiativeField.vue";
import RunnerSpentChip from "@/components/encounters/RunnerSpentChip.vue";
import { useCombatantSpeeds } from "@/composables/encounters/useCombatantSpeeds";
import { useRunnerCombatant } from "@/composables/encounters/useRunnerCombatant";
import { useHpMax } from "@/composables/party/useHpMax";
import { speedLine } from "@/rules/fight/creatureSpeed";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { Companion } from "@/types/companion.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { PartyMember } from "@/types/party.types";

/**
 * The card's first block (#1437 decisions 2 and 3): the numbers the DM asks for as they are now in the fight, and every
 * control that changes them without opening a stat block. Quick hit lives here on every layout, and a hit clears the
 * amount and leaves the card open. A hero at 0 HP gets death-save pips, which show the fight's tally (`death_saves`).
 */
const { combatant, monsters, partyMembers, companions = [] } = defineProps<{
  combatant: RunCombatant;
  monsters: readonly Monster[];
  partyMembers: readonly PartyMember[];
  /** Where a companion's speed is read from. */
  companions?: readonly Companion[];
}>();

const PIPS = [1, 2, 3] as const;

const store = useEncounterRunStore();
const { displayAc } = useRunnerCombatant(() => combatant);

const { speedsOf } = useCombatantSpeeds({ members: () => partyMembers, monsters: () => monsters, npcs: () => store.availableNpcs, companions: () => companions });
const speed = computed(() => speedLine(speedsOf(combatant)));

// Why a hero's maximum is what it is (the rules' reasons), as the sheet says it. A beast form has its own.
const { hpFor } = useHpMax();
const hpTip = computed(() => {
  const member = partyMembers.find((m) => m.id === combatant.party_member_id);
  return member && !member.wildshape_state ? hpFor(member, combatant.conditions).tip : undefined;
});

// A party member only: a monster at 0 is dead, and a companion has no saves here.
const saves = computed(() => combatant.death_saves);
// Shown at 0 HP whatever the tally says, so a third pip ticked by mistake can still be taken back.
const dying = computed(() => combatant.type === "player" && !!combatant.party_member_id && combatant.hp <= 0);

/** Ticking a pip sets the tally to that pip; ticking the highest one again takes one back. */
function tick(n: number, kind: "successes" | "failures") {
  const current = combatant.death_saves[kind];
  const next = current === n ? n - 1 : n;
  const { successes, failures } = combatant.death_saves;
  store.setDeathSaves(combatant.instance_id, kind === "successes" ? next : successes, kind === "failures" ? next : failures);
}
</script>
