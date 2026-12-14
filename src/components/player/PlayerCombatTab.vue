<template>
  <div class="space-y-3">
    <PlayerRollModeControl :creature="rolls.creature()" :rulings="dmRulings" :shown="ROLL_TARGETS" />

    <PlayerHideAction :member="member" :rolls="rolls" @roll="emit('roll', $event)" />

    <template v-if="!wildshapeMonster">
      <!-- Loadout shortcut -->
      <PlayerLoadout :member-id="member.id" />

      <!-- Feature actions: Rage, Cunning Action, Second Wind… (#976) -->
      <FeatureActionsCard :member="member" :features="features" :rolls="rolls" @roll="emit('roll', $event)" />
    </template>

    <PlayerAttackList
      :member="member"
      :rolls="rolls"
      :features="features"
      :wildshape-monster="wildshapeMonster"
      density="full"
      @roll="emit('roll', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, toRef } from "vue";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { CharacterRolls } from "@/composables/party/characterRolls";
import { dmRulingsOf } from "@/rules/dmRulings";
import type { DisadvantageTarget } from "@/rules/rollModeNotes";
import PlayerRollModeControl from "@/components/player/PlayerRollModeControl.vue";
import PlayerHideAction from "@/components/player/PlayerHideAction.vue";
import PlayerLoadout from "@/components/player/PlayerLoadout.vue";
import PlayerAttackList from "@/components/player/attacks/PlayerAttackList.vue";
import FeatureActionsCard from "@/components/features/FeatureActionsCard.vue";
import type { PartyMember } from "@/types/party.types";
import type { PlayerVisibleMonster } from "@/types/monster.types";

const props = defineProps<{
  member: PartyMember;
  /** The character's d20 answers: attacks and the Hide action's Stealth check ask it, conditions and features included. */
  rolls: CharacterRolls;
  wildshapeMonster?: PlayerVisibleMonster;
}>();
const dmRulings = computed(() => dmRulingsOf(props.member));
const emit = defineEmits<{ roll: [result: { label: string; dice: number; modifier: number; total: number }] }>();

// One feature graph for the whole tab: the action card, the rider pickers and the
// unarmed label read it instead of each building their own.
const features = useCharacterFeatures(toRef(() => props.member));

/** What this tab rolls, so the roll mode control names only the conditions that matter here. */
const ROLL_TARGETS = ["attack rolls", "ability checks"] as const satisfies readonly DisadvantageTarget[];
</script>
