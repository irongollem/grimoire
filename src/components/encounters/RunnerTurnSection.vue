<template>
  <section class="flex shrink-0 flex-col gap-3 border-b border-border px-3 py-3" aria-labelledby="turn-section-title" data-testid="turn-section">
    <h3 id="turn-section-title" class="text-label-lg font-bold text-foreground">This turn</h3>

    <!-- Saves its own rules ask for at the edges of this turn (#911 wave 7): a character rolls its own, any other creature is rolled here. -->
    <TurnSavePrompts :prompts="turnPrompts" :results="turnResults" :rolling="rollingTurnSave" @roll="rollTurnSave" />

    <div v-if="hasMap">
      <div class="flex items-baseline justify-between gap-2">
        <p class="text-body text-foreground" data-testid="turn-card-moving">
          <template v-if="speed !== null">Moving {{ used }} of {{ speed }} ft</template>
          <template v-else>Moved {{ used }} ft · Speed unknown</template>
        </p>
        <AppButton variant="ghost" size="sm" :icon="IconUndo" label="Back to start" :disabled="!canUndo" @click="emit('back-to-start')" />
      </div>
      <template v-if="speed !== null && bar">
        <!-- Two speeds long: gilt is what has been moved, the plain half is the speed, the dashed half a Dash. -->
        <div class="relative mt-2 h-2.5 overflow-hidden rounded-full border border-border bg-secondary" role="img" data-testid="move-bar" :aria-label="`Moved ${used} of ${speed} feet`">
          <span class="dash-half absolute inset-y-0 right-0" :style="{ left: bar.dashFrom * 100 + '%' }"></span>
          <span class="gilt absolute inset-y-0 left-0" :style="{ width: bar.moved * 100 + '%' }"></span>
        </div>
        <p class="mt-1 text-caption text-muted-foreground">Gilt: moved · then speed · dashed: a Dash</p>
      </template>
    </div>

    <div>
      <p v-if="nextTo" class="mb-1 text-caption text-muted-foreground" data-testid="turn-card-next-to">next to {{ nextTo }}</p>
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Spent this turn">
        <RunnerSpentChip label="Action" :used="!!combatant.action_used" @toggle="store.setActionUsed(combatant.instance_id, !combatant.action_used)" />
        <RunnerSpentChip label="Bonus action" :used="!!combatant.bonus_used" @toggle="store.setBonusUsed(combatant.instance_id, !combatant.bonus_used)" />
      </div>
    </div>

    <label class="flex items-center gap-2 text-caption text-muted-foreground">
      <span>Size (Enlarge or Reduce)</span>
      <AppSelect :model-value="sizeOverride" size="sm" aria-label="Size for this fight" @update:model-value="onSize">
        <option value="">{{ ownSizeLabel }}</option>
        <option v-for="size in MONSTER_SIZES" :key="size" :value="size" class="capitalize">{{ size }}</option>
      </AppSelect>
    </label>

    <div>
      <p class="text-caption text-muted-foreground" data-testid="turn-card-handoff">
        Damage and healing land on whoever is selected on the map or in the list, not only on {{ combatant.name }}.
        <template v-if="next">Next turn moves the card to {{ next.name }}.</template>
      </p>
      <AppButton class="mt-2" variant="primary" size="md" :icon="IconChevronRight" label="Next turn" :loading="store.busy" data-testid="turn-next" @click="store.passTurn()" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import RunnerSpentChip from "@/components/encounters/RunnerSpentChip.vue";
import { adjacentFoes, movementUsedOf } from "@/components/encounters/play/playRoster";
import { moveBarShares } from "@/components/encounters/play/playSpeed";
import TurnSavePrompts from "@/components/player/TurnSavePrompts.vue";
import { useActionResolution } from "@/composables/encounters/useActionResolution";
import { useCombatantSpeeds } from "@/composables/encounters/useCombatantSpeeds";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useTurnPrompts } from "@/composables/encounters/useEventSaves";
import { IconChevronRight, IconUndo } from "@/lib/icons";
import { monsterBehind } from "@/rules/fight/madeUpCreature";
import { nextTurnIndex } from "@/rules/turnOrder";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import { MONSTER_SIZES } from "@/types/monster.types";
import type { PartyMember } from "@/types/party.types";
import type { SaveAbility } from "@/types/statBlock.types";

/**
 * What only the active creature's card adds (#1437 decision 2, which turned frame 10's turn card into the card's turn
 * section): the saves its rules ask for at the edges of its turn, how far it has moved, what it has spent, its size and
 * the hand-over. The attacks are the type panel's; the Reaction is the manage block's. It reads and marks the runner's
 * store directly, so the map and the list need tell it nothing.
 */
const { combatant, partyMembers = [], hasMap = false } = defineProps<{
  combatant: RunCombatant;
  partyMembers?: readonly PartyMember[];
  /** The Move line and Back to start exist only where the fight has a map to move on. */
  hasMap?: boolean;
}>();
const emit = defineEmits<{ "back-to-start": [] }>();

const store = useEncounterRunStore();
const { data: companions } = useCompanions();

const monster = computed(() => monsterBehind(combatant, store.availableMonsters));
const member = computed(() => partyMembers.find((m) => m.id === combatant.party_member_id) ?? null);

// The turn's saves: read for the active combatant, so they show on its turn and no other.
const resolution = useActionResolution({ companions: () => (companions.value ? companions.value : []) });
const {
  prompts: turnPrompts,
  results: turnResults,
  rolling: rollingTurnSave,
  roll: rollTurnSave,
} = useTurnPrompts({
  combatant: () => combatant,
  member: () => member.value,
  effectsOnCombatant: true,
  creatureFor: (target) => resolution.creatureFor(target),
  rollOther: async (target, prompt) => {
    const rolled = await resolution.rollConditionSave({
      target,
      ability: prompt.ability as SaveAbility,
      dc: prompt.dc,
      label: `${prompt.from}: ${prompt.ability.toUpperCase()} save (DC ${prompt.dc})`,
      silent: true,
    });
    // A creature that automatically fails rolled no die: it counts as the lowest total.
    return rolled === null ? null : (rolled.total ?? 0);
  },
  turnKey: () => `${store.round}:${store.activeIndex}`,
});

const ownSizeLabel = computed(() => {
  const own = combatant.size ?? monster.value?.size;
  return own ? `Own size (${own})` : "Own size";
});
const sizeOverride = computed(() => (combatant.size_override ? combatant.size_override : ""));

const { walkingFeetOf } = useCombatantSpeeds({ members: () => partyMembers, monsters: () => store.availableMonsters, npcs: () => store.availableNpcs, companions: () => companions.value ?? [] });
const speed = computed(() => walkingFeetOf(combatant));
const used = computed(() => movementUsedOf(combatant));
// No known speed means no bar: a bar against 0 would read as full.
const bar = computed(() => (speed.value === null ? null : moveBarShares(used.value, speed.value)));
const canUndo = computed(() => (store.moveHistory[combatant.instance_id]?.length ?? 0) > 0);

const nextTo = computed(() => {
  const foes = adjacentFoes(combatant, store.combatants, store.factions, store.availableMonsters).map((f) => f.name);
  if (foes.length <= 2) return foes.join(" and ");
  return `${foes[0]} and ${foes.length - 1} more`;
});

const next = computed(() => {
  const order = store.sortedCombatants;
  const step = nextTurnIndex(order, store.activeIndex, store.round);
  return step && step.sortedIndex !== store.activeIndex ? order[step.sortedIndex] : null;
});

function onSize(value: string | number | null | undefined) {
  const size = MONSTER_SIZES.find((s) => s === value);
  store.setSizeOverride(combatant.instance_id, size ?? null);
}
</script>

<style scoped>
.gilt {
  background: var(--color-gold-500);
}

.dash-half {
  background: repeating-linear-gradient(135deg, transparent 0 0.25rem, color-mix(in oklab, var(--color-muted-foreground), transparent 55%) 0.25rem 0.375rem);
}
</style>
