import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { useCampaignGrants, useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { gearSettled } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { characterHpMax, combatantHpMax, hpMaxTip, shownHp, type HpMax } from "@/rules/hpMax";
import type { AppliedCondition } from "@/types/condition.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";

/** A character's hit points as a screen prints them. */
export interface MemberHp {
  /** The maximum: the stored number with what its rules add, halved by 2014 Exhaustion 4. */
  max: number;
  /** The current hit points, never above `max` once the features are known (until then the row's own number, so a loading screen does not cut it). */
  current: number;
  /** "45 (hit dice 40, Dwarven Toughness +5)": for a title, never empty. */
  tip: string;
  /** The maximum's parts. */
  parts: HpMax["parts"];
  /** Whether the features and the worn gear are both loaded. Until then `max` is only what is loaded: show it, never write against it. */
  known: boolean;
}

function hpOf(member: PartyMember, hp: HpMax, known: boolean): MemberHp {
  return { max: hp.max, current: known ? shownHp(member.current_hp, hp.max) : member.current_hp, tip: hpMaxTip(hp), parts: hp.parts, known };
}

/** What a write says when it cannot know the maximum. */
export const HP_MAX_UNKNOWN = "This character's features and gear have not loaded, so hit points were not changed. Try again.";

/**
 * The hit point maximum of every party member on a roster (the party page, the dashboard, the explore panel, the runner), as
 * the rules work it out: `party_members.max_hp` is only the part hit dice and Constitution make, and what a feature or a worn item
 * adds is found here. The features and the gear come from what the party screens already hold (`useCampaignGrants`, `useWornGear`),
 * so no screen asks for more. `conditions` are the ones to count: a live combatant's own, else the member's.
 */
export function useHpMax() {
  const grants = useCampaignGrants();
  const gear = useWornGear();
  const { ruleset } = useTableRuleset();
  const isKnown = (): boolean => grants.ready.value && gear.isReady.value;

  function hpMaxFor(member: PartyMember, conditions?: readonly AppliedCondition[]): HpMax {
    const extras = grants.ready.value ? memberD20Extras(member, grants.grantedFor(member), null, { worn: gear.wornGearFor(member.id), ready: gear.isReady.value }) : {};
    return characterHpMax({ member, creature: { ...extras, conditions: conditions ?? member.conditions ?? [] }, ruleset: ruleset.value });
  }

  /** The member's maximum and current hit points, as above. */
  function hpFor(member: PartyMember, conditions?: readonly AppliedCondition[]): MemberHp {
    return hpOf(member, hpMaxFor(member, conditions), isKnown());
  }

  async function settled(): Promise<void> {
    await grants.settled();
    await gearSettled(gear.isReady);
  }

  /** `settled`, and whether everything arrived: what a write from a roster asks, as `useMemberHpMax().readyToWrite` does for one. */
  async function readyToWrite(): Promise<boolean> {
    await settled();
    return isKnown();
  }

  return { hpMaxFor, hpFor, isKnown, isReady: grants.ready, settled, readyToWrite };
}

/**
 * The hit points of one character, for a screen about that character (the Hearth, the sheet, its editor): the features come from
 * that character's own grants (`useMemberGrants`), never the campaign's, so the screen asks for nothing it did not. While a
 * Wild Shape form is worn the character's own maximum stands (a 2024 form uses it, a 2014 form has its own pool): the gear stays on.
 */
export function useMemberHpMax(member: MaybeRefOrGetter<PartyMember>) {
  const grants = useMemberGrants(member);
  const gear = useWornGear();
  const { ruleset } = useTableRuleset();

  /** The hit points under `conditions`: the member's own by default, or the ones it will have (a long rest lowers Exhaustion before it heals). */
  function hpWith(conditions?: readonly AppliedCondition[]): MemberHp {
    const m = toValue(member);
    const granted = grants.granted.value;
    const extras = granted === undefined ? {} : memberD20Extras(m, granted, null, { worn: gear.wornGearFor(m.id), ready: gear.isReady.value });
    return hpOf(m, characterHpMax({ member: m, creature: { ...extras, conditions: conditions ?? m.conditions ?? [] }, ruleset: ruleset.value }), granted !== undefined && gear.isReady.value);
  }
  const hp = computed<MemberHp>(() => hpWith());

  async function settled(): Promise<void> {
    await grants.settled();
    await gearSettled(gear.isReady);
  }

  /**
   * Waits for the features and the gear and says whether they arrived. Every write that heals or damages asks first: the maximum
   * known before then can be lower than the real one, and the pools cap the current hit points to it (`ownPools`), so saving
   * from them would take hit points away for good.
   */
  async function readyToWrite(): Promise<boolean> {
    await settled();
    return hp.value.known;
  }

  return { hp, hpWith, settled, readyToWrite };
}

/**
 * A combatant's hit points in a fight, for a screen that has no sheet to read (a player's board, the play cards): the maximum it was
 * seeded with (its features already in it) with its own conditions on it, and the hit points shown never above it. Nothing is
 * written back: the combatant's `hp` and `max_hp` stay as the fight keeps them.
 */
export function useCombatantHpMax() {
  const { ruleset } = useTableRuleset();
  const maxOf = (c: Pick<RunCombatant, "max_hp" | "conditions" | "fight_effects">): number => combatantHpMax(c, ruleset.value);
  const hpOf = (c: Pick<RunCombatant, "hp" | "max_hp" | "conditions" | "fight_effects">): { hp: number; max: number } => {
    const max = maxOf(c);
    return { hp: shownHp(c.hp, max), max };
  };
  return { maxOf, hpOf };
}
