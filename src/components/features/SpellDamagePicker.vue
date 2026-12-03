<template>
  <div class="rounded-lg border border-border bg-muted/30 p-3 flex flex-col gap-2" @click.stop>
    <RiderChecklist :choice="choice" />

    <AppCheckbox v-if="canCrit" v-model="critical" label="Critical hit" hint="Doubles every damage die, not the bonuses" />

    <div class="flex flex-wrap items-center gap-2">
      <AppButton
        variant="primary"
        size="md"
        :disabled="rolling || lines.length === 0"
        label="Roll damage"
        @click="roll"
      />
      <AppButton variant="ghost" size="md" label="Cancel" @click="emit('cancel')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import RiderChecklist from "@/components/features/RiderChecklist.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { useRiderChoice } from "@/composables/features/useRiderChoice";
import { useSpellDamageRoll } from "@/composables/spells/useSpellDamageRoll";
import type { RollResult } from "@/lib/dice/dice";
import { useToast } from "@/composables/useToast";
import { spellShape } from "@/rules/features/resolve";
import type { PartyMember } from "@/types/party.types";

/**
 * The damage roll of one spell cast, with the riders the character's features offer for a spell or cantrip
 * (Potent Spellcasting, Arcane Amplification, #1409). The ticked riders join the spell's FIRST damage line in
 * one roll; later lines roll as the spell tabs always did. A rider that spends a use pays after every line is
 * rolled, never before: a cancelled dice prompt costs nothing.
 */
const { member, features, spellLevel, lines, label, canCrit = false, defaultCritical = false, senderName, silent = false } = defineProps<{
  member: PartyMember;
  /** The member's resolved features, owned by the parent so the graph is built once. */
  features: CharacterFeatures;
  /** The spell's OWN level, 0 for a cantrip; never the slot it was cast with. */
  spellLevel: number;
  /** The spell's damage lines at this cast, already scaled. */
  lines: readonly { dice: string; type?: string | null }[];
  /** The spell's name, the roll's label. */
  label: string;
  /** An attack-roll spell: shows the Critical hit checkbox. */
  canCrit?: boolean;
  defaultCritical?: boolean;
  senderName?: string;
  silent?: boolean;
}>();

const emit = defineEmits<{
  rolled: [results: RollResult[]];
  cancel: [];
}>();

const toast = useToast();
const { rollSpellLines } = useSpellDamageRoll();
// A spell rider is never a slot rider, so no slot level scales what is offered.
const choice = useRiderChoice({ member: () => member, features, attack: () => spellShape(spellLevel), slotScaling: false });

const critical = ref(defaultCritical);
watch(() => defaultCritical, next => { critical.value = next; });
const rolling = ref(false);

async function roll() {
  if (rolling.value || lines.length === 0) return;
  rolling.value = true;
  try {
    if (!choice.payable()) return;
    // The first line carries the ticked riders: one roll, so a critical doubles their dice with the spell's.
    const firstRiders = choice.chosen.value.flatMap(entry => {
      const dice = choice.expressionOf(entry);
      return dice && choice.flatOf(entry) !== 0 ? [{ dice, name: entry.rider.label }] : [];
    });
    const results = await rollSpellLines({ lines, label, critical: canCrit && critical.value, firstRiders, senderName, silent });
    // A cancelled prompt rolled nothing and costs nothing.
    if (!results) return;
    await choice.spendCosts();
    emit("rolled", results);
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't roll the damage."));
  } finally {
    rolling.value = false;
  }
}
</script>
