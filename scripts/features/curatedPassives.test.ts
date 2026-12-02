import { describe, expect, it } from "vitest";
import { agree, checkReadings, findingsFor, planWrites, writesSql, type CuratedPassive, type FeatureText } from "./curatedPassives.ts";

const row = (over: Partial<FeatureText> = {}): FeatureText => ({
  id: "r1",
  kind: "species_trait",
  name: "Darkvision",
  source: "srd-2014",
  ruleset: "2014",
  text: "You can see in dim light within 60 feet of you as if it were bright light.",
  toggle: null,
  activation: null,
  species: { name: "Dwarf", speed: { walk: 25 }, size: "medium" },
  ...over,
});
const toggles = new Set(["rage"]);
const darkvision: CuratedPassive = {
  verdict: "effects",
  passive: [{ kind: "sense", sense: "darkvision", feet: 60 }],
  evidence: "You can see in dim light within 60 feet of you as if it were bright light",
};

describe("findingsFor", () => {
  it("passes a reading whose evidence is in the text and whose effects parse", () => {
    expect(findingsFor(darkvision, row(), toggles)).toEqual([]);
  });

  it("fails evidence the text does not contain (a reader working from memory, not the row)", () => {
    expect(findingsFor({ ...darkvision, evidence: "You have darkvision out to 60 feet." }, row(), toggles)).toContain("evidence: not found word for word in the row's text");
  });

  it("fails a save 'against' word the engine never matches (it would sit on the sheet and never act)", () => {
    const entry: CuratedPassive = {
      verdict: "effects",
      passive: [{ kind: "d20_mode", test: { roll: "save", against: ["being charmed"] }, mode: "advantage" }],
      evidence: "You can see in dim light",
    };
    expect(findingsFor(entry, row(), toggles).some((f) => f.includes('"being charmed"'))).toBe(true);
  });

  it("fails a toggle no feature defines (the effect could never switch on)", () => {
    const entry: CuratedPassive = {
      verdict: "effects",
      passive: [{ kind: "defense", level: "resistance", damage_types: ["fire"], when: { toggle: "raging" } }],
      evidence: "You can see in dim light",
    };
    expect(findingsFor(entry, row(), toggles).some((f) => f.includes('"raging"'))).toBe(true);
  });

  it("fails a trait restating the species' own walking speed (counted twice on the sheet)", () => {
    const entry: CuratedPassive = {
      verdict: "effects",
      passive: [{ kind: "speed", mode: "walk", op: "add", value: [{ kind: "flat", value: 25 }] }],
      evidence: "You can see in dim light",
    };
    expect(findingsFor(entry, row(), toggles).some((f) => f.includes("restates the species' own walk speed"))).toBe(true);
  });

  it("fails a kind a reading may not write (an unlock is named by hand, not read from prose)", () => {
    const entry: CuratedPassive = { verdict: "effects", passive: [{ kind: "unlocks", system: "spellcasting" }], evidence: "You can see in dim light" };
    expect(findingsFor(entry, row(), toggles).some((f) => f.includes("unlocks is not one a reading may write"))).toBe(true);
  });

  it("fails an effects verdict with nothing in it, and a none verdict that carries effects", () => {
    expect(findingsFor({ verdict: "effects", passive: [], evidence: "You can see in dim light" }, row(), toggles)).toContain("passive: an effects entry needs at least one effect");
    expect(findingsFor({ ...darkvision, verdict: "none" }, row(), toggles)).toContain("passive: a none entry carries no effects");
  });
});

describe("agree", () => {
  it("agrees on the same effects listed in another order, with other key order and evidence", () => {
    const b: CuratedPassive = {
      verdict: "effects",
      passive: [
        { kind: "defense", damage_types: ["poison"], level: "resistance" },
        { kind: "d20_mode", mode: "advantage", test: { roll: "save", against: ["poison", "Poisoned"] } },
      ],
      evidence: "other words",
    };
    const a: CuratedPassive = { verdict: "effects", passive: [b.passive![1], b.passive![0]], evidence: "words" };
    expect(agree(a, b)).toBe(true);
  });

  it("does not agree when one reading has an effect the other lacks", () => {
    expect(agree(darkvision, { ...darkvision, passive: [...darkvision.passive!, { kind: "size", purpose: "carry", steps: 1 }] })).toBe(false);
  });

  it("agrees on the same abilities listed in another order (a set, not a sequence)", () => {
    const save = (abilities: ("int" | "wis" | "cha")[]): CuratedPassive => ({ verdict: "effects", passive: [{ kind: "d20_mode", test: { roll: "save", abilities, against: ["magic"] }, mode: "advantage" }], evidence: "x" });
    expect(agree(save(["int", "wis", "cha"]), save(["wis", "int", "cha"]))).toBe(true);
  });

  it("counts none and not_simple as agreeing (neither writes anything), but never with effects", () => {
    expect(agree({ verdict: "none", evidence: "x" }, { verdict: "not_simple", evidence: "y" })).toBe(true);
    expect(agree({ verdict: "none", evidence: "x" }, darkvision)).toBe(false);
  });

  it("does not agree when the numbers differ", () => {
    expect(agree(darkvision, { ...darkvision, passive: [{ kind: "sense", sense: "darkvision", feet: 120 }] })).toBe(false);
  });
});

describe("checkReadings and planWrites", () => {
  const rows = new Map([["r1", row()], ["r2", row({ id: "r2", name: "Age", text: "Dwarves mature at the same rate as humans." })]]);
  const none: CuratedPassive = { verdict: "none", evidence: "Dwarves mature at the same rate as humans." };

  it("writes only agreed effects, never a none, a disagreement or a row read once", () => {
    const report = checkReadings({ r1: darkvision, r2: none, r3: darkvision }, { r1: darkvision, r2: none }, rows, toggles);
    expect(report.usable).toEqual(["r1", "r2"]);
    expect(report.unknownRow).toEqual(["r3"]);
    expect(planWrites(report, { r1: darkvision, r2: none })).toEqual([{ id: "r1", passive: darkvision.passive }]);
  });

  it("takes a person's ruling over two readings that differ", () => {
    const ruled: CuratedPassive = { ...darkvision, passive: [{ kind: "sense", sense: "darkvision", feet: 60 }] };
    const report = checkReadings({ r1: darkvision }, { r1: { ...darkvision, passive: [{ kind: "sense", sense: "darkvision", feet: 30 }] } }, rows, toggles, { r1: ruled });
    expect(report.usable).toEqual(["r1"]);
    expect(report.disagree).toEqual([]);
  });
});

describe("writesSql", () => {
  it("touches only library rows that still have no passive effects of their own", () => {
    const sql = writesSql([{ id: "00000000-0000-0000-0000-000000000001", passive: darkvision.passive! }]);
    expect(sql).toContain("and f.user_id is null");
    expect(sql).toContain("and not f.mechanics ? 'passive'");
    expect(sql).not.toContain("provenance");
  });

  it("quotes text that carries an apostrophe (a label such as Giant's Heft would break the statement)", () => {
    const sql = writesSql([{ id: "00000000-0000-0000-0000-000000000001", passive: [{ kind: "ac_base", label: "Giant's Hide", base: 12, add: [], allows_shield: true }] }]);
    expect(sql).toContain("Giant''s Hide");
  });
});
