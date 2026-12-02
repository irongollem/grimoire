import { describe, expect, it } from "vitest";
import { agree, checkReadings, findingsFor, planWrites, resolveSpell, writesSql, type CuratedSpells, type LibrarySpell } from "./curatedSpells.ts";
import type { FeatureText } from "./libraryRows.ts";

const row = (over: Partial<FeatureText> = {}): FeatureText => ({
  id: "r1",
  kind: "species_trait",
  name: "Infernal Legacy",
  source: "srd-2014",
  ruleset: "2014",
  text: "You know the thaumaturgy cantrip. When you reach 3rd level, you can cast the hellish rebuke spell as a 2nd-level spell once with this trait.",
  toggle: null,
  activation: null,
  species: null,
  attunement: null,
  ...over,
});
const library: LibrarySpell[] = [
  { id: "srd_thaumaturgy", name: "Thaumaturgy", ruleset: "2014", source: "srd-2014" },
  { id: "srd_2024_thaumaturgy", name: "Thaumaturgy", ruleset: "2024", source: "srd-2024" },
  { id: "srd_hellish_rebuke", name: "Hellish Rebuke", ruleset: "2014", source: "srd-2014" },
  { id: "deepm_hellish_rebuke", name: "Hellish Rebuke", ruleset: "2014", source: "deepm" },
  { id: "toh_ember_lash", name: "Ember Lash", ruleset: "2014", source: "toh" },
  { id: "a_twin", name: "Twin Bolt", ruleset: "2014", source: "a5e" },
  { id: "b_twin", name: "Twin Bolt", ruleset: "2014", source: "wz" },
];
const legacy: CuratedSpells = {
  verdict: "spells",
  spells: [{ name: "Thaumaturgy" }, { name: "Hellish Rebuke", level: 3, free_cast: { uses: 1, resets_on: "long_rest" } }],
  evidence: "You know the thaumaturgy cantrip.",
};

describe("resolveSpell", () => {
  // Bug caught: a 2014 trait given the 2024 spell of the same name, which a 2014 sheet then reads with the wrong rules.
  it("takes the spell of the row's own edition", () => {
    expect(resolveSpell("thaumaturgy", row(), library)?.id).toBe("srd_thaumaturgy");
    expect(resolveSpell("Thaumaturgy", row({ ruleset: "2024" }), library)?.id).toBe("srd_2024_thaumaturgy");
  });

  it("prefers the SRD's of several books, and takes a book's own when it is the only one", () => {
    expect(resolveSpell("Hellish Rebuke", row(), library)?.id).toBe("srd_hellish_rebuke");
    expect(resolveSpell("Ember Lash", row(), library)?.id).toBe("toh_ember_lash");
  });

  it("resolves nothing when two other books share the name (the reading must not guess which)", () => {
    expect(resolveSpell("Twin Bolt", row(), library)).toBeNull();
  });
});

describe("findingsFor", () => {
  it("passes a reading whose spells resolve and whose evidence is in the text", () => {
    expect(findingsFor(legacy, row(), library)).toEqual([]);
  });

  // Bug caught: a misspelt name granted nothing, silently.
  it("fails a name that is no library spell of the row's edition", () => {
    const entry: CuratedSpells = { ...legacy, spells: [{ name: "Thamaturgy" }] };
    expect(findingsFor(entry, row(), library)).toContain('spells: "Thamaturgy" is no library spell of the row\'s edition (2014)');
  });

  it("fails a grant the parser refuses (a level past 20)", () => {
    const entry: CuratedSpells = { ...legacy, spells: [{ name: "Thaumaturgy", level: 21 }] };
    expect(findingsFor(entry, row(), library).length).toBeGreaterThan(0);
  });
});

describe("agree", () => {
  it("agrees on the same spells in another order and another case", () => {
    expect(agree(legacy, { ...legacy, spells: [legacy.spells![1], { name: "thaumaturgy" }] })).toBe(true);
  });

  it("does not agree when one reading gives the free cast and the other does not", () => {
    expect(agree(legacy, { ...legacy, spells: [{ name: "Thaumaturgy" }, { name: "Hellish Rebuke", level: 3 }] })).toBe(false);
  });
});

describe("planWrites and writesSql", () => {
  it("writes the resolved ids with the reading's level and free cast", () => {
    const rows = new Map([["r1", row()]]);
    const report = checkReadings({ r1: legacy }, { r1: legacy }, rows, library);
    expect(planWrites(report, rows, library, { r1: legacy })).toEqual([
      { id: "r1", grants: [{ spell_id: "srd_thaumaturgy" }, { spell_id: "srd_hellish_rebuke", level: 3, free_cast: { uses: 1, resets_on: "long_rest" } }] },
    ]);
  });

  it("touches only library rows with no spell grants of their own, and keeps their other grants", () => {
    const sql = writesSql([{ id: "00000000-0000-0000-0000-000000000001", grants: [{ spell_id: "srd_thaumaturgy" }] }]);
    expect(sql).toContain("and f.user_id is null");
    expect(sql).toContain("and not coalesce(f.mechanics -> 'grants' ? 'spells', false)");
    expect(sql).toContain("coalesce(f.mechanics -> 'grants', '{}'::jsonb) || jsonb_build_object('spells', v.spells)");
  });
});
