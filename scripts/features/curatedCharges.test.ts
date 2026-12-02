import { describe, expect, it } from "vitest";
import { agree, checkReadings, findingsFor, planWrites, writesSql, type CuratedCharges } from "./curatedCharges.ts";
import type { LibrarySpell } from "./curatedSpells.ts";
import type { FeatureText } from "./libraryRows.ts";

const wand = (over: Partial<FeatureText> = {}): FeatureText => ({
  id: "srd_srd_wand_of_fireballs",
  kind: "item",
  name: "Wand of Fireballs — wand, rare",
  source: "srd-2014",
  ruleset: "2014",
  text: "This wand has 7 charges. While holding it, you can use an action to expend 1 or more of its charges to cast the fireball spell (save DC 15) from it.",
  toggle: null,
  activation: null,
  species: null,
  attunement: true,
  ...over,
});
const library: LibrarySpell[] = [
  { id: "srd_fireball", name: "Fireball", ruleset: "2014", source: "srd-2014" },
  { id: "srd_2024_fireball", name: "Fireball", ruleset: "2024", source: "srd-2024" },
];
const reading: CuratedCharges = {
  verdict: "charges",
  charges: { max: 7, recharge: { when: "dawn", regain: "1d6 + 1", destroy_on_last: true }, spells: [{ name: "fireball", cost: 1, level: 3 }] },
  evidence: "This wand has 7 charges.",
};

describe("findingsFor", () => {
  it("passes a reading whose spell resolves and whose recharge is dice", () => {
    expect(findingsFor(reading, wand(), library)).toEqual([]);
  });

  // Bug caught: a recharge the server cannot roll ("a few") stored, so the wand never came back.
  it("fails a regain that is not all, a number or dice", () => {
    const bad: CuratedCharges = { ...reading, charges: { ...reading.charges!, recharge: { when: "dawn", regain: "a few" } } };
    expect(findingsFor(bad, wand(), library)).toContain('charges.recharge.regain: "a few" is not all, a number or dice');
  });

  // Bug caught: a misspelt spell that the wand then never cast.
  it("fails a spell that is no library spell of the item's edition", () => {
    const bad: CuratedCharges = { ...reading, charges: { ...reading.charges!, spells: [{ name: "Firebal", cost: 1 }] } };
    expect(findingsFor(bad, wand(), library).some((f) => f.includes('"Firebal"'))).toBe(true);
  });

  it("fails a maximum that is not a whole number of charges", () => {
    expect(findingsFor({ ...reading, charges: { ...reading.charges!, max: 0 } }, wand(), library)).toContain("charges.max: a whole number from 1 to 100");
  });
});

describe("agree", () => {
  it("agrees on dice written with or without spaces and a spell name in another case", () => {
    const b: CuratedCharges = { ...reading, charges: { ...reading.charges!, recharge: { when: "dawn", regain: "1d6+1", destroy_on_last: true }, spells: [{ name: "Fireball", cost: 1, level: 3 }] } };
    expect(agree(reading, b)).toBe(true);
  });

  // Bug caught: one reader's "becomes nonmagical" against the other's "not destroyed" threw away the whole wand's charges.
  it("agrees whatever the readings say about the last charge, and writes it only where both said so", () => {
    const quiet: CuratedCharges = { ...reading, charges: { ...reading.charges!, recharge: { when: "dawn", regain: "1d6+1" } } };
    expect(agree(reading, quiet)).toBe(true);
    const rows = new Map([["srd_srd_wand_of_fireballs", wand()]]);
    const report = checkReadings({ srd_srd_wand_of_fireballs: reading }, { srd_srd_wand_of_fireballs: quiet }, rows, library);
    expect(planWrites(report, rows, library, { srd_srd_wand_of_fireballs: reading }, {}, { srd_srd_wand_of_fireballs: quiet })[0]!.recharge).toEqual({ when: "dawn", regain: "1d6+1" });
  });

  it("does not agree on a different cost", () => {
    expect(agree(reading, { ...reading, charges: { ...reading.charges!, spells: [{ name: "Fireball", cost: 2, level: 3 }] } })).toBe(false);
  });
});

describe("planWrites and writesSql", () => {
  it("writes the maximum, the recharge without spaces, and the spell by its library id", () => {
    const rows = new Map([["srd_srd_wand_of_fireballs", wand()]]);
    const report = checkReadings({ srd_srd_wand_of_fireballs: reading }, { srd_srd_wand_of_fireballs: reading }, rows, library);
    expect(planWrites(report, rows, library, { srd_srd_wand_of_fireballs: reading }, {}, { srd_srd_wand_of_fireballs: reading })).toEqual([
      { id: "srd_srd_wand_of_fireballs", max: 7, recharge: { when: "dawn", regain: "1d6+1", destroy_on_last: true }, spells: [{ spell_id: "srd_fireball", cost: 1, level: 3 }] },
    ]);
  });

  // Bug caught: the upcast flag lost between the reading and the migration, so the Wand of Fireballs cannot take extra charges.
  it("carries upcast from the reading into the written spell", () => {
    const up: CuratedCharges = { ...reading, charges: { ...reading.charges!, spells: [{ name: "fireball", cost: 1, level: 3, upcast: true }] } };
    const rows = new Map([["srd_srd_wand_of_fireballs", wand()]]);
    const report = checkReadings({ srd_srd_wand_of_fireballs: up }, { srd_srd_wand_of_fireballs: up }, rows, library);
    expect(planWrites(report, rows, library, { srd_srd_wand_of_fireballs: up }, {}, { srd_srd_wand_of_fireballs: up })[0]!.spells).toEqual([{ spell_id: "srd_fireball", cost: 1, level: 3, upcast: true }]);
  });

  // Bug caught: "upcast": false or text passed through as if it were a reading's answer.
  it("fails an upcast that is not true", () => {
    const bad = { ...reading, charges: { ...reading.charges!, spells: [{ name: "fireball", cost: 1, upcast: false }] } } as unknown as CuratedCharges;
    expect(findingsFor(bad, wand(), library)).toContain("charges.spells[0].upcast: true, or leave it out");
  });

  // Bug caught: a rerun overwrote charges a DM or an earlier pass had already set.
  it("touches only items with no charges of their own, and keeps their other rules", () => {
    const sql = writesSql([{ id: "srd_srd_wand_of_fireballs", max: 7, recharge: null, spells: [] }]);
    expect(sql).toContain("and f.charges is null");
    expect(sql).toContain("coalesce(f.mechanics, '{}'::jsonb) || jsonb_build_object('spells', v.spells)");
  });
});
