<template>
  <BeastActionList v-if="wildshapeMonster" :monster="wildshapeMonster" :attacks="attacks" :density="density" />

  <!-- Compact is flat rows with rules between them, on the caller's own card; full is a card per group. -->
  <div v-else :class="compact ? 'divide-y divide-border' : 'space-y-3'">
    <!-- Equipped weapon list: the rows the DM's runner and the fight server list (usePcAttackRows), one card per held weapon -->
    <div v-if="attacks.weaponCards.value.length" :class="compact ? 'divide-y divide-border' : CARD">
      <WeaponAttackCard
        v-for="card in attacks.weaponCards.value"
        :key="card.inv.id"
        :card="card"
        :attacks="attacks"
        :member="member"
        :features="features"
        :density="density"
      />
    </div>

    <!-- Custom attacks — player-defined attacks not derived from equipment (#568) -->
    <PlayerCustomAttacks
      :member="member"
      :rolls="rolls"
      :density="density"
      @roll="emit('roll', $event)"
      @attacked="attacks.clearHidden"
    />

    <!-- Always-available melee attacks -->
    <div :class="compact ? 'divide-y divide-border' : CARD">
      <AttackLine :class="compact ? undefined : 'px-4 py-3'" :density="density" name="Unarmed Strike" tag="Proficient">
        <AttackRollButton
          :shown="attacks.unarmedShown.value"
          :tooltip="attacks.unarmedShown.value.title"
          @roll="attacks.rollUnarmedAttack($event)"
        />
        <DamageButton :active="attacks.damageOpen('unarmed')" @click="attacks.toggleDamage('unarmed')">
          <span v-if="!compact" class="text-label-lg text-foreground">Damage</span>
          <UnarmedDamageLabel :member="member" :martial-arts-die="attacks.martialArtsDie.value" class="text-label-lg text-foreground" />
          <span class="text-label-lg text-muted-foreground">bludgeoning</span>
        </DamageButton>
        <template #panel>
          <DamageRiderPicker
            v-if="attacks.damageOpen('unarmed')"
            class="mt-2"
            :member="member"
            :features="features"
            :attack="{ kind: 'unarmed' }"
            label="Unarmed Strike · Damage (bludgeoning)"
            :default-critical="attacks.lastCritical('unarmed')"
            @rolled="attacks.onDamageRolled('unarmed', $event)"
            @cancel="attacks.closeDamage()"
          />
        </template>
      </AttackLine>
      <AttackLine v-if="!compact" class="px-4 py-3" density="full" name="Improvised Weapon" tag="No proficiency">
        <AttackRollButton
          :shown="attacks.improvisedShown.value"
          :tooltip="attacks.improvisedShown.value.title"
          @roll="attacks.rollImprovisedAttack($event)"
        />
        <DamageButton @click="attacks.rollImprovisedDamage()">
          <span class="text-label-lg text-foreground">1d4</span>
          <span class="text-label-lg text-muted-foreground">{{ signedNum(attacks.improvisedAttackMod.value) }}</span>
        </DamageButton>
      </AttackLine>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AttackLine, { type AttackDensity } from "@/components/player/attacks/AttackLine.vue";
import AttackRollButton from "@/components/player/attacks/AttackRollButton.vue";
import BeastActionList from "@/components/player/attacks/BeastActionList.vue";
import DamageButton from "@/components/player/attacks/DamageButton.vue";
import WeaponAttackCard from "@/components/player/attacks/WeaponAttackCard.vue";
import PlayerCustomAttacks from "@/components/player/PlayerCustomAttacks.vue";
import UnarmedDamageLabel from "@/components/player/UnarmedDamageLabel.vue";
import DamageRiderPicker from "@/components/features/DamageRiderPicker.vue";
import { usePlayerAttacks, type AttackRollEvent } from "@/composables/player/usePlayerAttacks";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { CharacterRolls } from "@/composables/party/characterRolls";
import { signedNum } from "@/rules/weaponAttack";
import type { PartyMember } from "@/types/party.types";
import type { PlayerVisibleMonster } from "@/types/monster.types";

/**
 * Every attack the player can make now, shared by the Combat tab (`full`) and the Hearth (`compact`, #1437 y2):
 * the same rows and rolls, so the two cannot drift. It draws no heading; the page around it does.
 */
const { member, rolls, features, wildshapeMonster, density } = defineProps<{
  member: PartyMember;
  /** The character's d20 answers: conditions and features included. */
  rolls: CharacterRolls;
  /** The caller's feature graph, so a page builds it once. */
  features: CharacterFeatures;
  wildshapeMonster?: PlayerVisibleMonster;
  density: AttackDensity;
}>();
const emit = defineEmits<{ roll: [result: AttackRollEvent] }>();

const CARD = "rounded-lg border border-border bg-card overflow-hidden divide-y divide-border";
const compact = computed(() => density === "compact");

const attacks = usePlayerAttacks({
  member: () => member,
  rolls: () => rolls,
  features,
  onRoll: (result) => emit("roll", result),
});
</script>
