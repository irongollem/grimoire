import { describe, expect, it } from "vitest";
import { originFeatWrites, originFeatSpellInserts } from "./creationOriginFeat";
import type { ResolvedPicks } from "@/levelup/levelPicks";

const SCORES = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const base = {
  classChoices: { origin_feat_id: "skilled", feats: ["skilled"] },
  skills: {},
  masteries: [],
  tools: [],
  languages: [],
  scores: SCORES,
  featureGrants: [],
  featureSpells: { due: [], values: {}, isFeat: () => true, classHasSpellcasting: false },
  classResources: {},
};
const noPicks: ResolvedPicks = {
  record: { choices: {}, feats: [], swaps: {}, abilityIncreases: {} } as ResolvedPicks["record"],
  skills: {},
  masteries: { added: [], removed: [] },
};

describe("originFeatWrites", () => {
  it("stores the feat's picks in class_choices and makes the skills it gave proficient", () => {
    const picks: ResolvedPicks = {
      ...noPicks,
      record: { ...noPicks.record, choices: { skilled_skills: { added: ["arcana"], removed: [] } } } as ResolvedPicks["record"],
      skills: { arcana: { from: null, to: "proficient" } },
    };
    const out = originFeatWrites({ ...base, picks });
    expect(out.class_choices).toMatchObject({ origin_feat_id: "skilled", skilled_skills: ["arcana"] });
    expect(out.skill_proficiencies).toMatchObject({ arcana: "proficient" });
  });

  it("hands back the class choices untouched when the feat asked nothing", () => {
    expect(originFeatWrites({ ...base, picks: noPicks }).class_choices).toBe(base.classChoices);
  });

  it("gives the feat's fixed tool and language grants", () => {
    const out = originFeatWrites({ ...base, picks: noPicks, featureGrants: [{ tools: ["Thieves' Tools"], languages: ["Elvish"] }] });
    expect(out.tool_proficiencies).toEqual(["Thieves' Tools"]);
    expect(out.languages).toEqual(["Elvish"]);
  });

  it("turns a feat's spell pick into a feat-sourced row and refuses a row with no source", () => {
    expect(originFeatSpellInserts("m1", [{ spell_id: "s1", source_type: "feat" }])).toEqual([
      { spell_id: "s1", source_type: "feat", party_member_id: "m1" },
    ]);
    expect(() => originFeatSpellInserts("m1", [{ spell_id: "s1" }])).toThrow();
  });
});
