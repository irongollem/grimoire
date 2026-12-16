<template>
  <!-- A beast form with nothing to roll draws an empty list; the heading goes with it. -->
  <HearthSection title="Attacks" class="has-[.hearth-attack-list:empty]:hidden">
    <div class="hearth-attack-list">
      <PlayerAttackList
        :member="member"
        :rolls="sheet.rolls"
        :features="features"
        :wildshape-monster="sheet.beastMonster.value ?? undefined"
        density="compact"
        @roll="sheet.onChildRoll"
      />
    </div>
  </HearthSection>
</template>

<script setup lang="ts">
import HearthSection from "./HearthSection.vue";
import PlayerAttackList from "@/components/player/attacks/PlayerAttackList.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { useCharacterRolls } from "@/composables/party/useCharacterRolls";
import type { PartyMember } from "@/types/party.types";

/** The Combat tab's own attack rows on the Hearth (#1437 y2): one tap to attack or damage. */
const { member, sheet, features } = defineProps<{
  member: PartyMember;
  /** The turn's rolls, owned by the Hearth, which shows their toast. */
  sheet: ReturnType<typeof useCharacterRolls>;
  features: CharacterFeatures;
}>();
</script>
