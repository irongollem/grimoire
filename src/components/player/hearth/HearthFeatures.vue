<template>
  <!-- Kept mounted while hidden: only the card knows whether it has a row. -->
  <HearthSection v-show="card?.hasRows" title="Features">
    <FeatureActionsCard
      ref="card"
      compact
      only="uses"
      :member="member"
      :features="features"
      :rolls="rolls"
      @roll="emit('roll', $event)"
    />
  </HearthSection>
</template>

<script setup lang="ts">
import { useTemplateRef } from "vue";
import HearthSection from "./HearthSection.vue";
import FeatureActionsCard from "@/components/features/FeatureActionsCard.vue";
import type { RollToastResult } from "@/components/common/feedback/RollToast.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { CharacterRolls } from "@/composables/party/characterRolls";
import type { PartyMember } from "@/types/party.types";

/** What the character can spend or switch on this turn, with its uses as pips (#1437 y2). */
const { member, rolls, features } = defineProps<{
  member: PartyMember;
  rolls: CharacterRolls;
  features: CharacterFeatures;
}>();
const emit = defineEmits<{ roll: [result: RollToastResult] }>();

const card = useTemplateRef("card");
</script>
