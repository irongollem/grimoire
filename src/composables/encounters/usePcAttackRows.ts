import { computed, toRef, toValue, type ComputedRef, type MaybeRefOrGetter, type Ref } from "vue";
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { abilityModOf } from "@/composables/encounters/useRunnerPcAttacks";
import { inventoryItemRef } from "@/lib/itemRef";
import { availableAmmoFor, type CarriedGear } from "@/rules/fight/pcAttacks/gear";
import { offhandAbilityDamageOf, pcAttackRowsOf, type CarriedWeapon } from "@/rules/fight/pcAttacks/rows";
import { useCharacterFeatures, type CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { characterScores } from "@/rules/armorClass";
import { useWornGear } from "@/composables/party/useWornGear";
import type { PcAttackRow, PcMeleeAttackRow, PcRangedAttackRow, PcThrownAttackRow, PcCustomAttackRow } from "@/types/pcAttack.types";
import type { Item } from "@/types/item.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { PartyMember } from "@/types/party.types";

export interface PcAttackRowOptions {
  /** Defaults to the member's proficiency bonus. */
  profBonus?: MaybeRefOrGetter<number>;
  /** Defaults to the 5e ability modifier. */
  abilityMod?: (score: number) => number;
  /** The items the carried rows resolve in, when the caller holds a list gated for its viewer (a player's projection: an unidentified item has no `mechanics`). Absent: the named ids are read. */
  source?: Ref<Item[] | undefined>;
  /** The member's resolved features, when the caller already built them; absent, they are resolved here (the same cached reads). */
  features?: CharacterFeatures;
}

export interface PcAttackRows {
  melee: ComputedRef<PcMeleeAttackRow[]>;
  ranged: ComputedRef<PcRangedAttackRow[]>;
  thrown: ComputedRef<PcThrownAttackRow[]>;
  custom: ComputedRef<PcCustomAttackRow[]>;
  /** Every group in display order: melee, ranged, thrown, custom. */
  all: ComputedRef<PcAttackRow[]>;
  /** The party inventory rows carried by this member. */
  memberInventory: ComputedRef<PartyInventoryItem[]>;
  /** Item definitions for the carried rows, by item id. */
  vaultItemMap: ComputedRef<Map<string, Item>>;
  /** Weapons the member carries but does not hold (pack, belt, stored): the ones a turn's free interaction can draw. */
  carriedWeapons: ComputedRef<CarriedWeapon[]>;
}

/**
 * The attacks a party member can make right now, as reactive rows. The runner's attack list renders them, and the AI
 * table's fight reads the same rows to list and resolve a character's attacks. The weapon rules live in
 * `rules/fight/pcAttacks/rows` (pure, so the server uses them too); this wraps them in the browser's caches.
 */
export function usePcAttackRows(
  member: MaybeRefOrGetter<PartyMember | null | undefined>,
  options: PcAttackRowOptions = {},
): PcAttackRows {
  const { data: inventoryItems } = usePartyInventory();
  const { wornGearFor } = useWornGear();
  // Carried rows resolve by id, not through the edition-narrowed browse list (#961).
  const { items: vaultItems } = useStoredItemRefs(() => (inventoryItems.value ?? []).map(inventoryItemRef), options.source);

  // The features say whether the off-hand attack adds its ability modifier (Two-Weapon Fighting); `features` is built once per caller when it has them.
  const features = options.features ?? useCharacterFeatures(toRef(() => toValue(member) as PartyMember));
  const offhandAbilityDamage = computed(() => {
    const m = toValue(member);
    return m !== null && m !== undefined && offhandAbilityDamageOf(engineFeaturesOf(features.granted.value), m.ruleset);
  });

  const vaultItemMap = computed<Map<string, Item>>(() => {
    const map = new Map<string, Item>();
    for (const item of vaultItems.value) map.set(item.id, item);
    return map;
  });

  const memberInventory = computed(() => {
    const mid = toValue(member)?.id;
    return (inventoryItems.value ?? []).filter((i) => i.carried_by === mid);
  });

  const groups = computed(() => {
    const m = toValue(member);
    if (!m) return null;
    const gear: CarriedGear = {
      inventory: memberInventory.value,
      itemOf: (inv) => {
        const ref = inventoryItemRef(inv);
        return ref === null ? undefined : vaultItemMap.value.get(ref);
      },
    };
    return pcAttackRowsOf({
      member: m,
      // What the worn gear and held features set or raise: a Belt of Giant Strength is the Strength every attack here reads.
      scores: characterScores(m, { worn: wornGearFor(m.id), features: engineFeaturesOf(features.granted.value) }),
      inventory: gear.inventory,
      itemOf: gear.itemOf,
      // The stack that gives its magic is the stack a shot is drawn from (the same choice `useAmmoConsumption` makes).
      ammoFor: (tag) => availableAmmoFor(tag, gear),
      profBonus: options.profBonus !== undefined ? toValue(options.profBonus) : undefined,
      abilityMod: options.abilityMod ?? abilityModOf,
      offhandAbilityDamage: offhandAbilityDamage.value,
    });
  });

  const melee = computed(() => (groups.value === null ? [] : groups.value.melee));
  const ranged = computed(() => (groups.value === null ? [] : groups.value.ranged));
  const thrown = computed(() => (groups.value === null ? [] : groups.value.thrown));
  const custom = computed(() => (groups.value === null ? [] : groups.value.custom));
  const carriedWeapons = computed(() => (groups.value === null ? [] : groups.value.carriedWeapons));
  const all = computed<PcAttackRow[]>(() => [...melee.value, ...ranged.value, ...thrown.value, ...custom.value]);

  return { melee, ranged, thrown, custom, all, memberInventory, vaultItemMap, carriedWeapons };
}
