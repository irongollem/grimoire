<template>
  <div v-if="choice.offered.value.length" class="rounded-lg border border-border bg-muted/30 p-3 flex flex-col gap-2">
    <RiderChecklist :choice="choice" />
  </div>
</template>

<script setup lang="ts">
import RiderChecklist from "@/components/features/RiderChecklist.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { useRiderChoice } from "@/composables/features/useRiderChoice";
import { spellShape } from "@/rules/features/resolve";
import type { PartyMember } from "@/types/party.types";

/**
 * The spell riders a character's features offer (Potent Spellcasting, #1409) as a checklist, for a surface that rolls
 * the spell's damage itself (the effect resolver). It exposes its choice so that surface can add the ticked riders to
 * its roll and pay for them after. A spell rider is never a slot rider, so no slot level scales what is offered.
 */
const { member, features, spellLevel } = defineProps<{
  member: PartyMember;
  features: CharacterFeatures;
  /** The spell's OWN level, 0 for a cantrip; never the slot it was cast with. */
  spellLevel: number;
}>();

const choice = useRiderChoice({ member: () => member, features, attack: () => spellShape(spellLevel), slotScaling: false });
defineExpose({ choice });
</script>
