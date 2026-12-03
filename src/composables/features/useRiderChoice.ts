import { computed, ref, toRef, watch, type MaybeRefOrGetter } from "vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { useFeatureUses } from "@/composables/features/useFeatureUses";
import { useSpendFeatureSpellSlot } from "@/composables/features/useSpendFeatureSpellSlot";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { useToast } from "@/composables/useToast";
import { abilityMod } from "@/rules/weaponAttack";
import { spellSlotKey } from "@/rules/spellSlots";
import type { OfferedRider } from "@/rules/features/characterFeatures";
import { poolLabel } from "@/rules/features/characterFeatures";
import { riderFlatValue, type AddContext, type AttackShape } from "@/rules/features/resolve";
import type { PartyMember, SpellSlotEntry } from "@/types/party.types";

/**
 * Which damage riders a roll is offered, which the player ticked, and what ticking them costs (#976, #1409).
 * Shared by the weapon picker and the spell picker so both offer, default-tick, price and spend alike.
 *
 * `slotScaling: false` (a spell roll) offers riders without a slot level: a spell rider is never a slot rider,
 * and a cast level there would scale Divine Smite-style dice wrongly.
 */
export function useRiderChoice(input: {
  member: MaybeRefOrGetter<PartyMember>;
  features: CharacterFeatures;
  attack: MaybeRefOrGetter<AttackShape>;
  slotScaling?: boolean;
}) {
  const { features, slotScaling = true } = input;
  const member = toRef(input.member);
  const attack = toRef(input.attack);
  const toast = useToast();
  const uses = useFeatureUses(member, features.pools);
  const pools = uses.pools;
  const spendSlot = useSpendFeatureSpellSlot();
  const { scoresOf } = useMemberScores();

  // ── Spell slots (Divine Smite) ─────────────────────────────────────────────
  // Only Spellcasting and Pact Magic slots with a use left can be spent by a feature.
  const spendableSlots = computed<SpellSlotEntry[]>(() =>
    member.value.spell_slots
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

  const offered = computed(() => features.riders(attack.value, slotScaling ? chosenSlot.value?.level : undefined));

  function riderId(i: number): string {
    return `${offered.value[i].featureId}:${i}`;
  }

  // A rider that rides on a switched-on state (Rage), or that applies by itself (Dueling), starts ticked, since the
  // sheet already says it holds; the others start clear and the player decides (Sneak Attack depends on the table, not the sheet).
  const overrides = ref<Record<string, boolean>>({});
  function isPicked(i: number): boolean {
    if (unavailable(offered.value[i]) !== null) return false;
    const picked = overrides.value[riderId(i)];
    if (picked !== undefined) return picked;
    const { rider } = offered.value[i];
    // A rider that rides a switched-on state, or one that `auto` says applies by itself whenever what it states holds (Dueling's +2): nothing in
    // it waits on the table, so it starts ticked, and the player may still clear it.
    const byItself = rider.auto === true && !rider.once_per_turn && rider.against === undefined && rider.needs === undefined && rider.with === undefined;
    return (rider.requires_toggle !== undefined || byItself) && rider.cost === undefined;
  }
  function setPicked(i: number, on: boolean) {
    overrides.value = { ...overrides.value, [riderId(i)]: on };
  }

  function labelOf(key: string): string {
    return poolLabel(pools.value, key);
  }

  function unavailable(entry: OfferedRider): string | null {
    if (isSlotRider(entry) && chosenSlot.value === null) return "No spell slots left.";
    if (expressionOf(entry) === null) return "No damage dice at this level.";
    const cost = entry.rider.cost;
    if (cost?.kind === "uses" && !uses.payable({ key: cost.key, amount: cost.amount })) {
      return `No ${labelOf(cost.key)} left.`;
    }
    return null;
  }

  /** What a flat rider reads from this character (ability modifiers, proficiency, the granting class's level). */
  const addContext = computed<AddContext>(() => ({
    classLevel: 0,
    proficiencyBonus: member.value.proficiency_bonus,
    abilityMods: {
      str: abilityMod(scoresOf(member.value).str),
      dex: abilityMod(scoresOf(member.value).dex),
      con: abilityMod(scoresOf(member.value).con),
      int: abilityMod(scoresOf(member.value).int),
      wis: abilityMod(scoresOf(member.value).wis),
      cha: abilityMod(scoresOf(member.value).cha),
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
  const slotRiderPicked = computed(() => chosen.value.some(isSlotRider));

  /** The ticked riders as parts for `assembleDamage`. A flat 0 adds nothing; "+0" is not an expression the roller parses. */
  const chosenParts = computed<{ dice: string }[]>(() =>
    chosen.value.flatMap(entry => {
      const expression = expressionOf(entry);
      return expression && flatOf(entry) !== 0 ? [{ dice: expression }] : [];
    }),
  );

  /** What the ticked riders take from each pool, summed. */
  function costs(riders: OfferedRider[] = chosen.value): Map<string, number> {
    const tally = new Map<string, number>();
    for (const entry of riders) {
      const cost = entry.rider.cost;
      if (cost?.kind === "uses") tally.set(cost.key, (tally.get(cost.key) ?? 0) + cost.amount);
    }
    return tally;
  }

  /** Whether the pools cover every ticked rider together; toasts and answers false when they do not. */
  function payable(): boolean {
    for (const [key, amount] of costs()) {
      if (!uses.payable({ key, amount })) {
        toast.error(`Not enough ${labelOf(key)} left for those extras.`);
        return false;
      }
    }
    return true;
  }

  /** Pay for the ticked riders (or only `riders`, when some of them dealt no damage) after the dice were thrown: the slot of a slot rider, then the uses. A failure toasts; the roll stands. */
  async function spendCosts(riders: OfferedRider[] = chosen.value): Promise<void> {
    const slot = riders.some(isSlotRider) ? chosenSlot.value : null;
    // Read the tally before anything is spent, since spending changes what is payable.
    const tally = costs(riders);
    if (slot) {
      try {
        await spendSlot.mutateAsync({
          partyMemberId: member.value.id,
          slotLevel: slot.level,
          pool: slot.pool === "pact" ? "pact" : "spellcasting",
        });
      } catch (error) {
        toast.error(toast.fromError(error, "The roll was made, but the spell slot could not be spent."));
      }
    }
    for (const [key, amount] of tally) {
      try {
        await uses.spend({ key, amount });
      } catch (error) {
        toast.error(toast.fromError(error, `The roll was made, but ${labelOf(key)} could not be spent.`));
      }
    }
  }

  return {
    offered, riderId, isPicked, setPicked, unavailable, riderLabel, riderHint, flatOf, expressionOf,
    chosen, chosenParts, slotRiderPicked, spendableSlots, slotKey, chosenSlot, payable, spendCosts,
  };
}

export type RiderChoice = ReturnType<typeof useRiderChoice>;
