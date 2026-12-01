/**
 * What the library's first spells do while they last (#911 wave 10). Two things are held here: the data and the migration say the
 * same, and each seed does what it says through the readers a sheet uses, with the effect arriving the way the database serves it
 * (a row of `member.rule_effects`, as `put_spell_effect` copies it onto the target).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { jsonEqual } from "@/lib/library/importBaseline";
import { calculateAc } from "@/rules/armorClass";
import { characterSenses } from "@/rules/characterSenses";
import { applyDefenses } from "@/rules/combat/typedDamage";
import { creatureDefenses } from "@/rules/fight/creatureDefenses";
import { sheetSpeeds } from "@/rules/fight/creatureSpeed";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import type { RuleEffectsRow } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { SPELL_WHILE_ACTIVE } from "./spellWhileActive";

const MIGRATIONS = join(import.meta.dirname, "../../supabase/migrations");
const migration = readFileSync(join(MIGRATIONS, readdirSync(MIGRATIONS).find((f) => f.endsWith("_active_effects.sql"))!), "utf8");

/** The `(id, json)` pairs the migration's `update library_spells set while_active` writes. */
function migrationSeeds(): Record<string, unknown> {
  const seeds: Record<string, unknown> = {};
  for (const [, id, json] of migration.matchAll(/\('(srd_[a-z0-9_]+)', '(\[.*\])'\)/g)) seeds[id] = JSON.parse(json);
  return seeds;
}

const onSomebody = (id: string): RuleEffectsRow[] => [{ rule_id: "entry", label: id, value: null, effects: SPELL_WHILE_ACTIVE[id] }];
const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const memberRow = (id: string, class_choices = {}) => ({ class_choices, level: 5, unspent_levels: 0, proficiency_bonus: 3, ...scores, rule_effects: onSomebody(id) });
const NO_GEAR = { worn: [], ready: true };
const creatureOf = (id: string) => memberD20Extras(memberRow(id), [], null, NO_GEAR);
const speedsOf = (id: string, ruleset: RulesetKey, species: { fly?: number; swim?: number } | null = null) =>
  sheetSpeeds({ member: { speed: 30, origin_grants: { species: species === null ? null : { speed: { walk: 30, ...species }, subrace: null } } }, creature: creatureOf(id), ruleset }).speeds;

describe("the seeds", () => {
  // Bug caught: the migration and the data drifting apart, so a re-seed of the library undoes (or changes) what the migration put there.
  it("are the migration's, spell for spell", () => {
    const seeds = migrationSeeds();
    expect(Object.keys(seeds).sort()).toEqual(Object.keys(SPELL_WHILE_ACTIVE).sort());
    for (const [id, effects] of Object.entries(SPELL_WHILE_ACTIVE)) expect(jsonEqual(effects, seeds[id]), id).toBe(true);
  });
});

describe("Longstrider", () => {
  // Bug caught: the 2014 spell raising every speed (its text is the walking speed alone).
  it("2014 adds 10 feet to walking and invents no other speed", () => {
    expect(speedsOf("srd_srd_longstrider", "2014")).toEqual({ walk: 40 });
    expect(speedsOf("srd_srd_longstrider", "2014", { swim: 30 })).toEqual({ walk: 40, swim: 30 });
  });

  // Bug caught: "all" inventing a fly speed (10 feet of nothing) on a creature that cannot fly, and missing the swim speed it has.
  it("2024 adds 10 feet to every speed the creature has, and gives none it lacks", () => {
    expect(speedsOf("srd_srd_2024_longstrider", "2024")).toEqual({ walk: 40 });
    expect(speedsOf("srd_srd_2024_longstrider", "2024", { swim: 30 })).toEqual({ walk: 40, swim: 40 });
  });
});

describe("Darkvision", () => {
  const dark = (id: string, ruleset: RulesetKey, senses: string | null = null) => characterSenses({ ruleset, senses, rules: ruleExtrasOf(onSomebody(id)).rules }).darkvision;

  // Bug caught: the sheet's senses read the species' features and the senses text but never what lasts on the character, so the spell changed nothing.
  it("gives 60 feet in 2014 and 150 in 2024", () => {
    expect(dark("srd_srd_darkvision", "2014")).toBe(60);
    expect(dark("srd_srd_2024_darkvision", "2024")).toBe(150);
  });

  // Bug caught: the spell's range replacing a better one the character has (5e takes the larger, never the sum).
  it("never lowers a better darkvision", () => {
    expect(dark("srd_srd_darkvision", "2014", "darkvision 120 ft.")).toBe(120);
  });
});

describe("Barkskin", () => {
  const ac = (id: string, ruleset: RulesetKey) => calculateAc({ id: "m", ruleset, level: 5, unspent_levels: 0, proficiency_bonus: 3, class_choices: {}, rule_effects: onSomebody(id), ...scores }, [], [], []).total;

  // Bug caught: an `ac_floor` that never reached the sheet's armour class (it read gear and features, not what lasts on the character).
  it("lifts a bare 10 to 16 in 2014 and 17 in 2024", () => {
    expect(ac("srd_srd_barkskin", "2014")).toBe(16);
    expect(ac("srd_srd_2024_barkskin", "2024")).toBe(17);
  });
});

describe("Fly", () => {
  // Bug caught: a speed `add` on a mode the creature lacks counting from 0 but never being given, so the sheet showed no fly speed.
  it("gives a fly speed of 60 where there was none, in both editions", () => {
    expect(speedsOf("srd_srd_fly", "2014")).toEqual({ walk: 30, fly: 60 });
    expect(speedsOf("srd_srd_2024_fly", "2024")).toEqual({ walk: 30, fly: 60 });
  });

  // Bug caught: the spell replacing a better fly speed instead of adding to it.
  it("adds to a fly speed the creature has", () => {
    expect(speedsOf("srd_srd_fly", "2014", { fly: 30 }).fly).toBe(90);
  });
});

describe("Spider Climb", () => {
  // Bug caught: `as_walk` on a creature with no climb speed staying at 0, so the climb never showed.
  it("gives a climb speed equal to the walking speed, in both editions", () => {
    expect(speedsOf("srd_srd_spider_climb", "2014")).toEqual({ walk: 30, climb: 30 });
    expect(speedsOf("srd_srd_2024_spider_climb", "2024")).toEqual({ walk: 30, climb: 30 });
  });
});

describe("Protection from Poison", () => {
  const poisoned = (id: string, ruleset: RulesetKey) => {
    const { defenses } = creatureDefenses({ block: null, creature: { ...creatureOf(id), conditions: [] }, ruleset });
    return applyDefenses({ parts: [{ amount: 11, type: "poison" }, { amount: 11, type: "fire" }], defenses }).parts;
  };

  // Bug caught: the resistance listed on the sheet but missing from applied damage (or leaking onto other types).
  it("halves poison damage, rounding down, and no other type, in both editions", () => {
    for (const [id, ruleset] of [["srd_srd_protection_from_poison", "2014"], ["srd_srd_2024_protection_from_poison", "2024"]] as const) {
      expect(poisoned(id, ruleset).map((p) => [p.type, p.amount])).toEqual([["poison", 5], ["fire", 11]]);
    }
  });
});
