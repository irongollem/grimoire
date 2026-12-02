<template>
  <div class="rounded-lg border border-border bg-muted/30 p-3 flex flex-col gap-2" @click.stop>
    <div v-if="offered.length" class="flex flex-col gap-1.5">
      <div v-for="(entry, i) in offered" :key="riderId(i)">
        <AppCheckbox
          :model-value="isPicked(i)"
          :label="riderLabel(entry)"
          :hint="riderHint(entry)"
          :disabled="unavailable(entry) !== null"
          @update:model-value="(on: boolean) => setPicked(i, on)"
        />
        <p v-if="unavailable(entry)" class="ml-6 text-caption text-muted-foreground">{{ unavailable(entry) }}</p>
      </div>
    </div>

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

    <label v-if="slotRiderPicked" class="flex items-center gap-2">
      <span class="text-body text-foreground shrink-0">Spell slot</span>
      <AppSelect v-model="slotKey" size="sm" class="min-w-0 flex-1" aria-label="Spell slot to spend">
        <option v-for="slot in spendableSlots" :key="spellSlotKey(slot)" :value="spellSlotKey(slot)">
          Level {{ slot.level }} ({{ slot.max - slot.used }} left){{ slot.pool === "pact" ? ", Pact Magic" : "" }}
        </option>
      </AppSelect>
    </label>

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
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { useFeatureUses } from "@/composables/features/useFeatureUses";
import { useSpendFeatureSpellSlot } from "@/composables/features/useSpendFeatureSpellSlot";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useToast } from "@/composables/useToast";
import { type RollResult } from "@/lib/dice/dice";
import { rollDice } from "@/lib/dice/roller";
import { abilityMod } from "@/rules/weaponAttack";
import { spellSlotKey } from "@/rules/spellSlots";
import type { SpellSlotEntry } from "@/types/party.types";
import type { OfferedRider } from "@/rules/features/characterFeatures";
import { martialArtsDieOf, poolLabel } from "@/rules/features/characterFeatures";
import { kindsPlural } from "@/rules/fight/spells/creatureKind";
import { assembleDamage, dieRuleNotes, dieRulesFor, unarmedDamageBase } from "@/rules/features/damageRoll";
import { riderFlatValue, weaponDiceFor, type AddContext, type AttackShape } from "@/rules/features/resolve";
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
const memberRef = toRef(() => member);
const uses = useFeatureUses(memberRef, features.pools);
const pools = uses.pools;

const spendSlot = useSpendFeatureSpellSlot();
const { sendRoll } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();

// ── Spell slots (Divine Smite) ───────────────────────────────────────────────
// Only Spellcasting and Pact Magic slots with a use left can be spent by a feature.
const spendableSlots = computed<SpellSlotEntry[]>(() =>
  member.spell_slots
    .filter(slot => (slot.pool === "spellcasting" || slot.pool === "pact") && slot.used < slot.max)
    .sort((a, b) => a.level - b.level),
);
const slotKey = ref<string | null>(null);
const chosenSlot = computed<SpellSlotEntry | null>(
  () => spendableSlots.value.find(slot => spellSlotKey(slot) === slotKey.value) ?? spendableSlots.value[0] ?? null,
);
// An unchosen slot reads as the lowest one, so the select shows what will be spent.
watch(chosenSlot, slot => { slotKey.value = slot ? spellSlotKey(slot) : null; }, { immediate: true });

function isSlotRider(entry: OfferedRider): boolean {
  return entry.rider.cost?.kind === "spell_slot" || entry.rider.dice.kind === "slot";
}

// The scores in effect (gear and features over the stored ones), never the stored columns.
const { scoresOf } = useMemberScores();

const offered = computed(() => features.riders(attack, chosenSlot.value?.level));
const slotRiderPicked = computed(() => chosen.value.some(isSlotRider));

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

function riderId(i: number): string {
  return `${offered.value[i].featureId}:${i}`;
}

// A rider that rides on a switched-on state (Rage), or that applies by itself (Dueling), starts ticked, since the
// sheet already says it holds; the others start clear and the player decides (Sneak Attack depends on the table, not the sheet).
const overrides = ref<Record<string, boolean>>({});
function isPicked(i: number): boolean {
  if (unavailable(offered.value[i]) !== null) return false;
  const chosen = overrides.value[riderId(i)];
  if (chosen !== undefined) return chosen;
  const { rider } = offered.value[i];
  // A rider that rides a switched-on state, or one that `auto` says applies by itself whenever what it states holds (Dueling's +2): nothing in
  // it waits on the table, so it starts ticked, and the player may still clear it.
  const byItself = rider.auto === true && !rider.once_per_turn && rider.against === undefined && rider.needs === undefined && rider.with === undefined;
  return (rider.requires_toggle !== undefined || byItself) && rider.cost === undefined;
}
function setPicked(i: number, on: boolean) {
  overrides.value = { ...overrides.value, [riderId(i)]: on };
}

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

function unavailable(entry: OfferedRider): string | null {
  if (isSlotRider(entry) && chosenSlot.value === null) return "No spell slots left.";
  if (expressionOf(entry) === null) return "No damage dice at this level.";
  const cost = entry.rider.cost;
  if (cost?.kind === "uses" && !uses.payable({ key: cost.key, amount: cost.amount })) {
    return `No ${labelOf(cost.key)} left.`;
  }
  return null;
}

function labelOf(key: string): string {
  return poolLabel(pools.value, key);
}

/** What a flat rider reads from this character (ability modifiers, proficiency, the granting class's level). */
const addContext = computed<AddContext>(() => ({
  classLevel: 0,
  proficiencyBonus: member.proficiency_bonus,
  abilityMods: {
    str: abilityMod(scoresOf(member).str),
    dex: abilityMod(scoresOf(member).dex),
    con: abilityMod(scoresOf(member).con),
    int: abilityMod(scoresOf(member).int),
    wis: abilityMod(scoresOf(member).wis),
    cha: abilityMod(scoresOf(member).cha),
  },
}));

/** The rider's flat amount for this character, or null when it is not a flat rider. */
function flatOf(entry: OfferedRider): number | null {
  // A feat has no granting class, so "class level" reads the levels the character has spent on classes.
  const classLevel = entry.classLevel === null ? features.levelsSpent.value : entry.classLevel;
  return riderFlatValue(entry.rider, { ...addContext.value, classLevel });
}

/** The expression handed to the damage roll: dice, or a signed flat amount. Null when unavailable. */
function expressionOf(entry: OfferedRider): string | null {
  const flat = flatOf(entry);
  if (flat === null) return entry.dice;
  return flat >= 0 ? `+${flat}` : String(flat);
}

function riderLabel(entry: OfferedRider): string {
  const expression = expressionOf(entry);
  return expression ? `${entry.rider.label} ${expression}` : entry.rider.label;
}

function riderHint(entry: OfferedRider): string | undefined {
  const bits: string[] = [];
  if (entry.rider.once_per_turn) bits.push("Once per turn");
  if (isSlotRider(entry)) bits.push("Spends a spell slot");
  const cost = entry.rider.cost;
  if (cost?.kind === "uses") bits.push(`Spends ${cost.amount} ${labelOf(cost.key)}`);
  return bits.length ? bits.join(". ") : undefined;
}

const chosen = computed(() => offered.value.filter((_, i) => isPicked(i)));

function assemble() {
  return assembleDamage({
    base: weaponDamage.value.base,
    modifier: weaponDamage.value.modifier,
    riders: chosen.value.flatMap(entry => {
      const expression = expressionOf(entry);
      // A flat 0 adds nothing; "+0" is not an expression the roller parses.
      return expression && flatOf(entry) !== 0 ? [{ dice: expression }] : [];
    }).concat(chosenExtra.value.map(e => ({ dice: e.dice }))),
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
    const costs = new Map<string, number>();
    for (const entry of chosen.value) {
      const cost = entry.rider.cost;
      if (cost?.kind === "uses") costs.set(cost.key, (costs.get(cost.key) ?? 0) + cost.amount);
    }
    for (const [key, amount] of costs) {
      if (!uses.payable({ key, amount })) {
        toast.error(`Not enough ${labelOf(key)} left for those extras.`);
        return;
      }
    }

    const slot = slotRiderPicked.value ? chosenSlot.value : null;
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

    if (slot) {
      try {
        await spendSlot.mutateAsync({
          partyMemberId: member.id,
          slotLevel: slot.level,
          pool: slot.pool === "pact" ? "pact" : "spellcasting",
        });
      } catch (error) {
        toast.error(toast.fromError(error, "The roll was made, but the spell slot could not be spent."));
      }
    }

    for (const [key, amount] of costs) {
      try {
        await uses.spend({ key, amount });
      } catch (error) {
        toast.error(toast.fromError(error, `The roll was made, but ${labelOf(key)} could not be spent.`));
      }
    }
    emit("rolled", result);
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't roll the damage."));
  } finally {
    rolling.value = false;
  }
}
</script>
