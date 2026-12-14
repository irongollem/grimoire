<template>
  <div
    v-if="called !== null"
    class="flex flex-col gap-2 rounded-lg border border-l-4 border-border border-l-tone-info bg-card p-3"
  >
    <p class="text-eyebrow text-tone-info">The DM calls a {{ called }} rest</p>
    <template v-if="called === 'short'">
      <p v-if="backKnown || diceSentence" class="text-body">{{ [backSentence, diceSentence].filter(Boolean).join(" ") }}</p>
    </template>
    <template v-else>
      <ul v-if="comesBack.length > 0" class="flex flex-col gap-1 text-body">
        <li v-for="back in comesBack" :key="back.line" class="flex items-center gap-1.5">
          <span class="text-elven-green" aria-hidden="true">✓</span> {{ back.line }}
        </li>
      </ul>
      <p v-else-if="backKnown" class="text-body">Nothing to recover.</p>
      <p v-if="slowHealing" class="text-body">You regain no hit points from the rest itself. {{ diceSentence }}</p>
    </template>
    <div class="flex flex-wrap gap-1.5">
      <AppButton
        v-if="canSpend"
        variant="primary"
        size="md"
        class="pointer-coarse:min-h-11"
        label="Spend a hit die"
        :disabled="resting"
        @click="openRest(called)"
      />
      <AppButton
        variant="subtle"
        size="md"
        class="pointer-coarse:min-h-11"
        label="Done resting"
        :loading="resting"
        :disabled="resting"
        @click="finishCalledRest"
      />
    </div>
  </div>

  <!-- Outside the card: taking the rest clears the call and the card, and what follows it must still show. -->
  <RestDialog
    v-if="called !== null || restDialog !== null || recharged.length > 0"
    :member="member"
    :mode="restDialog"
    :effective-spell-slots="member.spell_slots"
    :recharged="recharged"
    @close="restDialog = null"
    @done-recharged="recharged = []"
    @confirm="onRestConfirm"
  />
  <RestSaveDialog :open="saves !== null" :prompts="saves === null ? [] : saves" :results="saveResults" :rolling="rollingSave" @close="saves = null" @roll="rollSave" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import RestDialog from "@/components/player/RestDialog.vue";
import RestSaveDialog from "@/components/player/RestSaveDialog.vue";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useCharacterRest } from "@/composables/party/useCharacterRest";
import { useCharacterSpells } from "@/composables/party/useCharacterSpells";
import { useClassHitDice } from "@/composables/party/useClassHitDice";
import { useMemberHpMax } from "@/composables/party/useHpMax";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { isDeadHero } from "@/rules/heroHp";
import { hitDicePools, longRestHitDice } from "@/rules/hitDicePools";
import { restComesBack } from "@/rules/rest/restComesBack";
import { restSheetUpdate } from "@/rules/rest/restSheetUpdate";
import { wildShapeRulesFor } from "@/rules/wildshape";
import type { PartyMember } from "@/types/party.types";

/**
 * A rest the DM called, waiting for this hero on the Hearth (#1437 y3): what comes back, the hit dice, and the two ways to
 * take it. Renders nothing without a call. Keep it mounted while the hero is shown, not only while a rest is called: the
 * saves and recharged items that follow the rest belong to it.
 */
const { member } = defineProps<{ member: PartyMember }>();

const called = computed(() => (isDeadHero(member) || !member.rest_called ? null : member.rest_called));
const { saves, saveResults, rollingSave, resting, restDialog, recharged, openRest, rollSave, onRestConfirm, finishCalledRest } = useCharacterRest(() => member);

const { data: classRows } = useCharacterClasses(computed(() => member.id));
const { hitDieOf } = useClassHitDice(classRows);
const dice = computed(() => (classRows.value === undefined ? null : hitDicePools(classRows.value, hitDieOf)));
const slowHealing = useIsRuleEnabled("slow_natural_healing");
/** A short rest spends hit dice; a long one only under Slow Natural Healing, as `take_spellcasting_rest` does. */
const spendsDice = computed(() => called.value === "short" || slowHealing.value);
const canSpend = computed(() => spendsDice.value && dice.value !== null && dice.value.left > 0);

const diceSentence = computed(() => {
  const pools = dice.value;
  if (pools === null) return "";
  if (pools.left === 0) return "You have no hit dice left.";
  const perDie = new Map<number, number>();
  for (const pool of pools.pools) {
    if (pool.die !== null && pool.left > 0) perDie.set(pool.die, (perDie.get(pool.die) || 0) + pool.left);
  }
  const sizes = [...perDie].sort(([a], [b]) => b - a);
  const detail = sizes.length === 1 ? `d${sizes[0][0]}` : sizes.map(([die, left]) => `${left} d${die}`).join(", ");
  return `You have ${pools.left} hit ${pools.left === 1 ? "die" : "dice"}${detail ? ` (${detail})` : ""}.`;
});

const { granted } = useMemberGrants(() => member);
const { data: spells } = useCharacterSpells(computed(() => member.id));
const { hpWith } = useMemberHpMax(() => member);
// A long rest first lowers Exhaustion, so it heals to the maximum the character will have then.
const hpAfter = computed(() =>
  hpWith(restSheetUpdate(member, "long", wildShapeRulesFor(null, [], member.ruleset)).conditions ?? member.conditions),
);
/** Whether everything the list is read from has loaded, so an empty one can say there is nothing. */
const backKnown = computed(
  () => granted.value !== undefined && spells.value !== undefined && classRows.value !== undefined && (called.value === "short" || hpAfter.value.known),
);
const comesBack = computed(() => {
  const rest = called.value;
  if (rest === null || !backKnown.value) return [];
  return restComesBack({
    member,
    rest,
    spellSlots: member.spell_slots,
    features: granted.value === undefined ? [] : granted.value,
    spells: spells.value === undefined ? [] : spells.value,
    hp: hpAfter.value.known ? hpAfter.value : null,
    slowHealing: slowHealing.value,
    hitDiceBack: dice.value === null ? 0 : longRestHitDice(member.ruleset, dice.value),
  });
});

const backSentence = computed(() => {
  if (!backKnown.value) return "";
  const names = comesBack.value.map((back) => back.name);
  if (names.length === 0) return "Nothing to recover.";
  if (names.length === 1) return `You get back ${names[0]}.`;
  const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} come back.`;
});
</script>
