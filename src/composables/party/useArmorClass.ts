import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { createSharedComposable } from "@vueuse/core";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCampaignGrants, useMemberGrants, type MemberChoices } from "@/composables/features/useGrantedClassFeatures";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import type { AppliedCondition } from "@/types/condition.types";
import { calculateAc, type AcBreakdown, type AcMember } from "@/rules/armorClass";

/** What AC reads of a character, and the conditions it carries. A `PartyMember` satisfies it. */
export type AcSubject = AcMember & MemberChoices & { conditions?: readonly AppliedCondition[] | null };

/**
 * Reactive Armour Class, per party member, for a roster (the dashboard, the party page, the runner).
 *
 * AC is worked out from the character, what they have on, the features they hold and their conditions (see
 * `@/rules/armorClass` for the rules); nothing is stored. The features come from the campaign's shared grants
 * (`useCampaignGrants`, the same instance Jack of All Trades reads), so this adds no request to a screen that already shows
 * one of them. A screen of one character asks only for that character: `useMemberArmorClass`. A live combatant passes its own conditions (a Shield of Faith or Mage Armor put on it in the fight). Swapping armour or
 * moving a shield on the paper doll updates every sheet at once.
 *
 * Wild Shape is not applied here: a shaped character's AC is the beast's, so
 * call sites keep `wildshape_state?.beast_ac ?? acFor(member)`.
 *
 * Shared across all v-for rows via `createSharedComposable` — each row
 * (RunnerCombatantRow/Card, PartyTrackerRow, ...) would otherwise instantiate its
 * own copy and re-scan the inventory and item catalog per row.
 */
function useArmorClassImpl() {
  const gear = useWornGear();
  const grants = useCampaignGrants();

  /** The AC and the lines that make it up. `conditions` are the ones to count: a live combatant's own, else the member's. Until `isReady` the features are none. */
  function acBreakdownFor(member: AcSubject, conditions?: readonly AppliedCondition[]): AcBreakdown {
    return calculateAc(member, gear.gearByMember.value[member.id] ?? [], engineFeaturesOf(grants.grantedFor(member)), conditions ?? member.conditions ?? []);
  }

  /** The AC total. Excludes Wild Shape; call sites apply `beast_ac ?? acFor(member)`. */
  function acFor(member: AcSubject, conditions?: readonly AppliedCondition[]): number {
    return acBreakdownFor(member, conditions).total;
  }

  /**
   * True once the gear and the features are known. Until then every AC reads as if nothing were worn and nothing were granted,
   * so anything that rolls or writes against the calculated AC must wait for `settled()`, and a display may show the
   * number it shows while the inventory loads.
   */
  const isReady = computed(() => gear.isReady.value && grants.ready.value);

  /** Resolves once what the number is worked out from has loaded (the class rows and what they grant; the gear reads with the screen, as it always has): a roll or a write against AC awaits this. */
  async function settled(): Promise<void> {
    await grants.settled();
  }

  return { acFor, acBreakdownFor, wornGearFor: gear.wornGearFor, gearReady: gear.isReady, isReady, settled };
}

/** Shared across all instances (see composable docstring above). */
export const useArmorClass = createSharedComposable(useArmorClassImpl);

/**
 * Armour Class of one character, for a screen about that character (the Hearth, the sheet, its editor): the features come from
 * that character's own grants (`useMemberGrants`, the same queries Jack of All Trades reads there), never the campaign's, so
 * the screen asks for nothing it did not. The calculation is the same function as the roster's.
 *
 * `features` replaces the grants with features the caller already holds (a character not yet saved, whose species the form
 * has loaded): when it returns an array, no grants are read for the member. A null member (a lightbox with nothing open) reads nothing.
 */
export function useOptionalMemberArmorClass(
  member: MaybeRefOrGetter<AcSubject | null | undefined>,
  options: { features?: () => readonly EngineFeature[] | undefined } = {},
) {
  const gear = useWornGear();
  const given = () => (options.features === undefined ? undefined : options.features());
  const grants = useMemberGrants(() => (given() === undefined ? (toValue(member) ?? null) : null));

  function features(): readonly EngineFeature[] {
    const own = given();
    if (own !== undefined) return own;
    return grants.granted.value === undefined ? [] : engineFeaturesOf(grants.granted.value);
  }

  /** The AC and its lines, counting the member's own conditions; null with no character. */
  const breakdown = computed<AcBreakdown | null>(() => {
    const m = toValue(member);
    if (!m) return null;
    return calculateAc(m, gear.gearByMember.value[m.id] ?? [], features(), m.conditions ?? []);
  });
  /** The AC total, excluding Wild Shape (callers keep `beast_ac ?? ac`); null with no character. */
  const ac = computed(() => (breakdown.value === null ? null : breakdown.value.total));

  const isReady = computed(() => gear.isReady.value && (given() !== undefined || grants.granted.value !== undefined));

  async function settled(): Promise<void> {
    if (given() === undefined) await grants.settled();
  }

  return { breakdown, ac, isReady, settled, wornGearFor: gear.wornGearFor };
}

/** {@link useOptionalMemberArmorClass} for a screen that always has its character: the AC and its lines are never null. */
export function useMemberArmorClass(member: MaybeRefOrGetter<AcSubject>, options: { features?: () => readonly EngineFeature[] | undefined } = {}) {
  const core = useOptionalMemberArmorClass(member, options);
  const breakdown = computed<AcBreakdown>(() => {
    if (core.breakdown.value === null) throw new Error("useMemberArmorClass was given no character");
    return core.breakdown.value;
  });
  const ac = computed(() => breakdown.value.total);
  return { ...core, breakdown, ac };
}
