import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";

/**
 * What the library's first spells do to their target while they last (#911 wave 10), by library spell id: `library_spells.while_active`.
 * The migration `*_active_effects.sql` writes the same values, and the test beside this file holds the two equal, so a re-seed of the
 * library (`scripts/seed-library-spells.ts` puts them back after the import) never undoes them. Exact in both editions' words:
 * Longstrider's 2014 text is +10 to walking, the 2024 text +10 to every speed the creature has.
 */
const DISGUISE: PassiveEffect[] = [{ kind: "unlocks", system: "disguise" }];
const FLY_60: PassiveEffect[] = [{ kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: 60 }] }];
const CLIMB_AS_WALK: PassiveEffect[] = [{ kind: "speed", mode: "climb", op: "as_walk", value: [] }];
const RESIST_POISON: PassiveEffect[] = [{ kind: "defense", level: "resistance", damage_types: ["poison"] }];

export const SPELL_WHILE_ACTIVE: Readonly<Record<string, readonly PassiveEffect[]>> = {
  srd_srd_longstrider: [{ kind: "speed", mode: "walk", op: "add", value: [{ kind: "flat", value: 10 }] }],
  srd_srd_2024_longstrider: [{ kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: 10 }] }],
  srd_srd_darkvision: [{ kind: "sense", sense: "darkvision", feet: 60 }],
  srd_srd_2024_darkvision: [{ kind: "sense", sense: "darkvision", feet: 150 }],
  srd_srd_barkskin: [{ kind: "ac_floor", value: 16 }],
  srd_srd_2024_barkskin: [{ kind: "ac_floor", value: 17 }],
  srd_srd_fly: FLY_60,
  srd_srd_2024_fly: FLY_60,
  srd_srd_spider_climb: CLIMB_AS_WALK,
  srd_srd_2024_spider_climb: CLIMB_AS_WALK,
  srd_srd_protection_from_poison: RESIST_POISON,
  srd_srd_2024_protection_from_poison: RESIST_POISON,
  srd_srd_disguise_self: DISGUISE,
  srd_srd_2024_disguise_self: DISGUISE,
  srd_srd_alter_self: DISGUISE,
  srd_srd_2024_alter_self: DISGUISE,
};
