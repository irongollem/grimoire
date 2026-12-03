<template>
  <div class="rounded-lg border border-border bg-muted/30 p-3 flex flex-col gap-2" @click.stop>
    <RiderChecklist :choice="choice" />

    <div v-if="extra.length" class="flex flex-col gap-1.5">
      <AppCheckbox
        v-for="(e, i) in extra"
        :key="extraId(i)"
        :model-value="isExtraPicked(i)"
        :label="extraLabel(e)"
        :hint="extraHint(e)"
        @update:model-value="(on: boolean) => setExtraPicked(i, on)"
      />
    </div>

    <AppCheckbox v-model="critical" label="Critical hit" hint="Doubles every damage die, not the bonuses" />

    <div class="flex flex-wrap items-center gap-2">
      <AppButton
        variant="primary"
        size="md"
        :disabled="rolling || preview === null"
        :label="preview ? `Roll ${preview}` : 'Roll damage'"
        @click="roll"
      />
      <AppButton variant="ghost" size="md" label="Cancel" @click="emit('cancel')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, toRef, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import RiderChecklist from "@/components/features/RiderChecklist.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { useRiderChoice } from "@/composables/features/useRiderChoice";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useToast } from "@/composables/useToast";
import { type RollResult } from "@/lib/dice/dice";
import { rollDice } from "@/lib/dice/roller";
import { abilityMod } from "@/rules/weaponAttack";
import { martialArtsDieOf } from "@/rules/features/characterFeatures";
import { kindsPlural } from "@/rules/fight/spells/creatureKind";
import { assembleDamage, dieRuleNotes, dieRulesFor, unarmedDamageBase } from "@/rules/features/damageRoll";
import { weaponDiceFor, type AttackShape } from "@/rules/features/resolve";
import type { PartyMember } from "@/types/party.types";
import type { WeaponExtraDamage } from "@/types/itemRules.types";

/**
 * The damage roll for one attack, with the riders the character's features
 * offer for it (#976): Sneak Attack, Rage, and the rest. Shared by the player's
 * Combat tab and the encounter runner so both roll, spend and double on a
 * critical hit the same way.
 *
 * A rider that spends a use or a spell slot pays when the dice are rolled,
 * never before: a cancelled physical-dice prompt costs nothing. A slot rider
 * (2014 Divine Smite) asks which slot, and its dice follow that slot's level.
 *
 * An Unarmed Strike passes no `base`/`modifier`: the picker works them out from
 * the character (1 + Strength, or a Monk's Martial Arts die).
 */
const { member, features, attack, base, modifier, label, defaultCritical = false, extra = [], natural20 = false, senderName, silent = false } = defineProps<{
  member: PartyMember;
  /** The member's resolved features, owned by the parent so the graph is built once. */
  features: CharacterFeatures;
  attack: AttackShape;
  /** The weapon's own dice ("1d8"). Omit for an Unarmed Strike. */
  base?: string;
  /** The ability modifier added to the weapon's damage. Omit for an Unarmed Strike. */
  modifier?: number;
  /** The roll's label, e.g. "Rapier · Damage (piercing)". */
  label: string;
  /** Whether the last attack roll with this weapon was a critical hit. */
  defaultCritical?: boolean;
  /** The weapon's own extra damage ("an extra 2d6 fire"), offered beside the features' riders. Unarmed strikes pass none. */
  extra?: readonly WeaponExtraDamage[];
  /** Whether the last attack's d20 fell on 20, which an extra that waits on one (Vicious Weapon) starts ticked for. */
  natural20?: boolean;
  senderName?: string;
  silent?: boolean;
}>();

const emit = defineEmits<{
  rolled: [result: RollResult];
  cancel: [];
}>();

const toast = useToast();
const { promptRoll } = usePromptedRoll();
const { sendRoll } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const choice = useRiderChoice({ member: () => member, features, attack: () => attack });
const { chosen, chosenParts } = choice;

// The scores in effect (gear and features over the stored ones), never the stored columns.
const { scoresOf } = useMemberScores();

// ── What the weapon itself rolls ─────────────────────────────────────────────
const weaponDamage = computed(() => {
  if (attack.kind === "unarmed") {
    return unarmedDamageBase({
      strMod: abilityMod(scoresOf(member).str),
      dexMod: abilityMod(scoresOf(member).dex),
      martialArtsDie: martialArtsDieOf(features.granted.value),
    });
  }
  return { base: base ?? "1d4", modifier: modifier ?? 0 };
});

// ── The weapon's own extra damage ────────────────────────────────────────────
// An extra with nothing to decide (no command word, no creature type, a natural 20 that fell) starts ticked, since the
// weapon says it adds itself; one that waits on a fact only the table knows (the target's type, a natural 20 on physical
// dice) is offered unticked, so the player says it applies.
const extraOverrides = ref<Record<string, boolean>>({});
const extraId = (i: number): string => `extra:${i}`;
function isExtraPicked(i: number): boolean {
  const chosenByPlayer = extraOverrides.value[extraId(i)];
  if (chosenByPlayer !== undefined) return chosenByPlayer;
  const e = extra[i];
  return e.choice !== true && e.against === undefined && e.not_against === undefined && (e.on === undefined || natural20);
}
function setExtraPicked(i: number, on: boolean) {
  extraOverrides.value = { ...extraOverrides.value, [extraId(i)]: on };
}
function extraLabel(e: WeaponExtraDamage): string {
  return `${e.label} ${e.dice}${e.type === undefined ? "" : ` ${e.type}`}`;
}
function extraHint(e: WeaponExtraDamage): string | undefined {
  const bits: string[] = [];
  if (e.against !== undefined) bits.push(`Only against ${kindsPlural(e.against)}`);
  if (e.not_against !== undefined) bits.push(`Not against ${kindsPlural(e.not_against)}`);
  if (e.on === "natural_20") bits.push("On a natural 20");
  if (e.choice === true) bits.push("When you choose to use it");
  return bits.length > 0 ? bits.join(". ") : undefined;
}
const chosenExtra = computed(() => extra.filter((_, i) => isExtraPicked(i)));

const critical = ref(defaultCritical);
watch(() => defaultCritical, next => { critical.value = next; });

function assemble() {
  return assembleDamage({
    base: weaponDamage.value.base,
    modifier: weaponDamage.value.modifier,
    riders: chosenParts.value.concat(chosenExtra.value.map(e => ({ dice: e.dice }))),
    critical: critical.value,
  });
}

/** What the roll button shows: the dice about to be thrown. Null when the weapon's expression cannot be read. */
const preview = computed(() => {
  try {
    // "2d8 + 6d6 + 3": dice joined by plus signs, a flat bonus or penalty last.
    const parts = assemble().parts;
    const dice = parts.filter(p => !/^[+-]/.test(p));
    const flat = parts.filter(p => /^[+-]/.test(p)).map(p => `${p[0] === "-" ? "−" : "+"} ${p.slice(1)}`);
    return [dice.join(" + "), ...flat].filter(Boolean).join(" ");
  } catch {
    return null;
  }
});

const rolling = ref(false);

/** A roll with no dice (an Unarmed Strike's 1 + Strength): nothing to throw, so no dice prompt, but it still goes to the chat. */
async function rollFlat(total: number, text: string): Promise<RollResult> {
  const result: RollResult = { ...rollDice({}, total), label: text, isDamage: true };
  if (!silent) await sendRoll(result, null, senderName).catch(e => reportChatFailure(e, "post the roll to the chat"));
  return result;
}

async function roll() {
  if (rolling.value) return;
  rolling.value = true;
  try {
    if (!choice.payable()) return;

    const { counts, modifier: total } = assemble();
    // Great Weapon Fighting and its kin: what the held features do to the dice this attack throws (an unarmed strike has none to give).
    const diceRules = attack.kind === "weapon" ? weaponDiceFor(features.granted.value, attack) : null;
    const dieRules = diceRules === null ? [] : dieRulesFor(diceRules, weaponDamage.value.base, counts, critical.value);
    const dieNotes = diceRules === null ? [] : dieRuleNotes(diceRules);
    const names = [...chosen.value.map(entry => entry.rider.label), ...chosenExtra.value.map(e => e.label)];
    const text = [label, ...names].join(" + ") + (critical.value ? " (Critical)" : "");
    const result = Object.keys(counts).length === 0
      ? await rollFlat(total, text)
      : await promptRoll({ counts, modifier: total, label: text, isDamage: true, senderName, silent, ...(dieRules.length === 0 ? {} : { dieRules, reasons: dieNotes }) });
    if (!result) return;

    await choice.spendCosts();
    emit("rolled", result);
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't roll the damage."));
  } finally {
    rolling.value = false;
  }
}
</script>
