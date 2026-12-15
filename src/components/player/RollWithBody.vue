<template>
  <PlayerRollModeControl :creature="rolls.creature()" :rulings="rulings" :shown="ALL_D20" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import PlayerRollModeControl from "@/components/player/PlayerRollModeControl.vue";
import { useCharacterD20 } from "@/composables/party/useCharacterRolls";
import { dmRulingsOf } from "@/rules/dmRulings";
import type { DisadvantageTarget } from "@/rules/rollModeNotes";
import type { PartyMember } from "@/types/party.types";

/**
 * The inside of the Roll with chip (#1437 t11): the character as a roll sees it, so the lines name every condition and
 * ruling that meets the pick. Its own file so the chip in the layout loads none of this (features, worn gear, a Wild Shape
 * form) until the player opens it.
 */
const { member } = defineProps<{ member: PartyMember }>();

/** Every d20 the player makes from anywhere in the portal, so the lines name every condition that matters. */
const ALL_D20 = ["attack rolls", "ability checks", "saving throws"] as const satisfies readonly DisadvantageTarget[];

const { rolls } = useCharacterD20(() => member);
const rulings = computed(() => dmRulingsOf(member));
</script>
