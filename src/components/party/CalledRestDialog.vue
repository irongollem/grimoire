<template>
  <RestDialog
    :member="member"
    :mode="mode"
    :effective-spell-slots="member.spell_slots"
    @close="emit('close')"
    @confirm="(hitDice, healing) => emit('confirm', hitDice, healing)"
  />
</template>

<script setup lang="ts">
import RestDialog from "@/components/player/RestDialog.vue";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import type { PartyMember } from "@/types/party.types";

/** The sheet's own rest dialog, opened by the DM for one hero and read in that hero's edition, as the hero's sheet reads it. */
const props = defineProps<{ member: PartyMember; mode: "short" | "long" | null }>();
const emit = defineEmits<{ close: []; confirm: [hitDice: Record<string, number>, healing: number | "full"] }>();
provideCharacterRuleset(() => props.member);
</script>
