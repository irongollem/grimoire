import { describe, expect, it } from "vitest";
import type { EngineFeature } from "../../systems/dnd5e/engine/subject.types.ts";
import type { PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";
import { DAMAGE_TYPES } from "../../types/damage.types.ts";
import { applyDefenses } from "../combat/typedDamage.ts";
import { emptyDefenses, type Defenses } from "../../types/statBlock.types.ts";
import { creatureDefenses, defenseLines } from "./creatureDefenses.ts";
import { filterImmuneConditions } from "./targeting.ts";

const feature = (id: string, name: string, ...passive: PassiveEffect[]): EngineFeature => ({ feature: { id, name }, mechanics: { passive } });
const BPS = ["bludgeoning", "piercing", "slashing"];
const printed = (over: Partial<Defenses>): Defenses => ({ ...emptyDefenses(), ...over });
const hit = (defenses: Defenses, type: "fire" | "slashing" | "poison" | "psychic", properties: Array<"magical"> = []) =>
  applyDefenses({ parts: [{ amount: 10, type }], defenses, properties }).total;

describe("creatureDefenses", () => {
  it("is the printed block's own defenses when the rules find nothing more", () => {
    const block = { defenses: printed({ resistances: [{ types: ["fire"] }], condition_immunities: ["Charmed"] }) };
    const { defenses, grants } = creatureDefenses({ block, creature: { conditions: [] }, ruleset: "2014" });
    expect(defenses).toEqual(block.defenses);
    expect(grants.map((g) => g.source.label)).toEqual(["Stat block", "Stat block"]);
  });

  it("is empty for a character in its own shape with nothing that gives a defense", () => {
    expect(creatureDefenses({ block: null, creature: { conditions: [] }, ruleset: "2024" }).defenses).toEqual(emptyDefenses());
  });

  // Bug caught: party members had no defenses at all (`combatantDefenses` read only a stat block), so a tiefling took fire damage in full.
  it("counts a species trait, and names it", () => {
    const tiefling = feature("tiefling_hellish_resistance", "Hellish Resistance", { kind: "defense", level: "resistance", damage_types: ["fire"] });
    const { defenses, grants } = creatureDefenses({ block: null, creature: { conditions: [], features: [tiefling] }, ruleset: "2014" });
    expect(hit(defenses, "fire")).toBe(5);
    expect(grants).toEqual([{ level: "resistance", defense: { types: ["fire"] }, source: { kind: "feature", id: "tiefling_hellish_resistance", label: "Hellish Resistance" } }]);
  });

  // Bug caught: an item's defense reached the sheet but not the fight, so Armor of Resistance did nothing in the runner.
  it("counts a worn item's defense", () => {
    const items = [{ effect: { kind: "defense", level: "resistance", damage_types: ["fire"] } as PassiveEffect, source: { kind: "item" as const, id: "ring", label: "Ring of Fire Resistance" } }];
    expect(hit(creatureDefenses({ block: null, creature: { conditions: [], items }, ruleset: "2024" }).defenses, "fire")).toBe(5);
  });

  // Bug caught: a feature and the stat block both resisting fire halved the damage twice.
  it("never stacks two sources of one resistance (PHB 2014 ch. 9 'Damage Resistance and Vulnerability')", () => {
    const block = { defenses: printed({ resistances: [{ types: ["fire"] }] }) };
    const tiefling = feature("t", "Hellish Resistance", { kind: "defense", level: "resistance", damage_types: ["fire"] });
    expect(hit(creatureDefenses({ block, creature: { conditions: [], features: [tiefling] }, ruleset: "2014" }).defenses, "fire")).toBe(5);
  });

  // Bug caught: "all" was kept as a word and matched no damage type, so "resistance to all damage" resisted nothing.
  it("expands 'all' to every damage type, less the ones it excepts", () => {
    const all = feature("a", "Stoneskin", { kind: "defense", level: "resistance", damage_types: ["all"], except: ["psychic"] });
    const { defenses } = creatureDefenses({ block: null, creature: { conditions: [], features: [all] }, ruleset: "2014" });
    expect(defenses.resistances[0]?.types).toEqual(DAMAGE_TYPES.filter((t) => t !== "psychic"));
    expect(hit(defenses, "fire")).toBe(5);
    expect(hit(defenses, "psychic")).toBe(10);
  });

  // Bug caught: the bypass was dropped on the way from the engine, so "nonmagical" resistance halved a magic sword's damage too.
  it("keeps `unless`: a nonmagical resistance does not count against magical damage", () => {
    const skin = feature("s", "Stone Skin", { kind: "defense", level: "resistance", damage_types: BPS, unless: ["magical"] });
    const { defenses } = creatureDefenses({ block: null, creature: { conditions: [], features: [skin] }, ruleset: "2014" });
    expect(hit(defenses, "slashing")).toBe(5);
    expect(hit(defenses, "slashing", ["magical"])).toBe(10);
  });

  // Bug caught: a condition immunity from a feature never reached the save that imposes the condition.
  it("counts a condition immunity from a feature", () => {
    const dwarf = feature("d", "Fearless", { kind: "condition_immunity", conditions: ["Frightened"] });
    const { defenses } = creatureDefenses({ block: null, creature: { conditions: [], features: [dwarf] }, ruleset: "2024" });
    expect(filterImmuneConditions(["Frightened", "Prone"], defenses)).toEqual({ apply: ["Prone"], immune: ["Frightened"] });
  });

  // Bug caught: a name or type the rules do not know (a row from a newer app) was copied into `Defenses`, where `applyDefenses` would never match it
  // but the sheet would list it as a defense the character has.
  it("leaves out a damage type or condition the rules do not know", () => {
    const odd = feature("odd", "Odd", { kind: "defense", level: "resistance", damage_types: ["sonic"] }, { kind: "condition_immunity", conditions: ["Dazed"] });
    const { defenses, grants } = creatureDefenses({ block: null, creature: { conditions: [], features: [odd] }, ruleset: "2014" });
    expect(defenses).toEqual(emptyDefenses());
    expect(grants).toEqual([]);
  });

  describe("Petrified (SRD 5.1 and 5.2 'Conditions')", () => {
    const petrified = (ruleset: "2014" | "2024") => creatureDefenses({ block: null, creature: { conditions: [{ name: "Petrified" }] }, ruleset }).defenses;
    // Bug caught: Petrified was only a table of d20 modes; its resistance to all damage was nowhere.
    it("resists every damage type in both editions", () => {
      for (const ruleset of ["2014", "2024"] as const) for (const type of ["fire", "slashing", "psychic"] as const) expect(hit(petrified(ruleset), type), `${ruleset} ${type}`).toBe(5);
    });
    it("2014 is immune to poison damage and the Poisoned condition; 2024 only to the condition", () => {
      expect(hit(petrified("2014"), "poison")).toBe(0);
      expect(petrified("2014").condition_immunities).toEqual(["Poisoned"]);
      expect(hit(petrified("2024"), "poison")).toBe(5);
      expect(petrified("2024").condition_immunities).toEqual(["Poisoned"]);
    });
  });

  describe("Raging (PHB 2014 and 2024 'Rage')", () => {
    const raging = [{ name: "Raging" }];
    const resisted = (creature: Parameters<typeof creatureDefenses>[0]["creature"], ruleset: "2014" | "2024" = "2014") => hit(creatureDefenses({ block: null, creature, ruleset }).defenses, "slashing");
    // Bug caught: Rage's resistance was added by the edge function only, so the browser runner and the solo fight took full damage from a raging barbarian's hit.
    it("resists bludgeoning, piercing and slashing", () => {
      expect(resisted({ conditions: raging, wearing: { armor: "none", wornArmor: null, shield: null } })).toBe(5);
      expect(resisted({ conditions: raging, wearing: { armor: "medium", wornArmor: null, shield: null } }, "2024")).toBe(5);
      expect(hit(creatureDefenses({ block: null, creature: { conditions: raging }, ruleset: "2014" }).defenses, "fire")).toBe(10);
    });
    // Bug caught: Rage counted in heavy armor, which the rule withholds ("you can't be wearing heavy armor").
    it("does not resist in heavy armor", () => {
      expect(resisted({ conditions: raging, wearing: { armor: "heavy", wornArmor: null, shield: null } })).toBe(10);
    });
    // Bug caught: an unread inventory read as "wearing nothing", so a raging barbarian in plate resisted for the moment before the gear loaded.
    it("is not applied while what is worn is not known", () => {
      expect(resisted({ conditions: raging, wearing: "unknown" })).toBe(10);
    });
  });

  // Bug caught: the Rage toggle on the sheet was read as the resistance too; only the Raging condition (what the fight puts on the barbarian) resists.
  it("a switched-on rage toggle alone resists nothing", () => {
    expect(hit(creatureDefenses({ block: null, creature: { conditions: [], toggles: ["rage"] }, ruleset: "2014" }).defenses, "slashing")).toBe(10);
  });
});

describe("defenseLines", () => {
  const linesOf = (creature: Parameters<typeof creatureDefenses>[0]["creature"], block: Parameters<typeof creatureDefenses>[0]["block"] = null) =>
    defenseLines(creatureDefenses({ block, creature, ruleset: "2014" }).grants);

  it("is nothing for a creature with no defenses, so no empty line is drawn", () => {
    expect(linesOf({ conditions: [] })).toEqual([]);
  });

  // Bug caught: Petrified listed thirteen damage types, which is a wall of text where "all damage" says it.
  it("says 'all damage' for a defense that covers every type, and names what it leaves out", () => {
    expect(linesOf({ conditions: [{ name: "Petrified" }] }).map((l) => [l.label, l.items.map((i) => i.text)])).toEqual([
      ["Resistances", ["all damage"]],
      ["Immunities", ["poison"]],
      ["Condition immunities", ["poisoned"]],
    ]);
    const all = feature("a", "Stoneskin", { kind: "defense", level: "resistance", damage_types: ["all"], except: ["psychic"] });
    expect(linesOf({ conditions: [], features: [all] })[0]?.items[0]?.text).toBe("all damage except psychic");
  });

  // Bug caught: two sources of one resistance showed as two entries, which reads as stacking, or the second source was never named.
  it("shows one item for a defense two sources give, naming both", () => {
    const ring = [{ effect: { kind: "defense", level: "resistance", damage_types: ["fire"] } as PassiveEffect, source: { kind: "item" as const, id: "ring", label: "Ring of Fire Resistance" } }];
    const tiefling = feature("t", "Hellish Resistance", { kind: "defense", level: "resistance", damage_types: ["fire"] });
    expect(linesOf({ conditions: [], features: [tiefling], items: ring })[0]?.items).toEqual([{ text: "fire", sources: ["Hellish Resistance", "Ring of Fire Resistance"] }]);
  });

  it("words a bypass the way a stat block does", () => {
    const skin = feature("s", "Stone Skin", { kind: "defense", level: "resistance", damage_types: BPS, unless: ["magical"] });
    expect(linesOf({ conditions: [], features: [skin] })[0]?.items[0]?.text).toBe("bludgeoning, piercing, and slashing from nonmagical attacks");
  });
});
