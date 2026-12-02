import { describe, expect, it } from "vitest";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import { fightingStyleName, grantsPick, pickIdsOf, picksFor, spellPickIdsOf } from "./featurePicks";

const UUID = "11111111-2222-3333-4444-555555555555";
const spellChoice = { key: "mi_spell", label: "Spell", pick: { kind: "spell" as const, lists: ["Wizard"], level: 1, free_cast: true }, count: { kind: "per_grant" as const, amount: 1 }, replace_on_level_up: false };
const featChoice = { key: "asi_feat", label: "Feat", pick: { kind: "feat" as const }, count: { kind: "per_grant" as const, amount: 1 }, replace_on_level_up: false };
const mechanics = { choices: [spellChoice, featChoice] } as unknown as FeatureMechanics;
const names = {
  feature: (id: string) => (id === UUID ? "Alert" : null),
  spell: (id: string) => ({ srd_srd_shield: "Shield", [UUID]: "Homebrew Bolt" })[id] ?? null,
};

describe("picksFor", () => {
  it("resolves a spell pick through spell names, a homebrew UUID included, and a feat pick through feature names", () => {
    const picks = picksFor(mechanics, { mi_spell: ["srd_srd_shield", UUID], asi_feat: [UUID] }, names);
    expect(picks).toEqual([
      { key: "mi_spell", label: "Spell", values: ["Shield", "Homebrew Bolt"] },
      { key: "asi_feat", label: "Feat", values: ["Alert"] },
    ]);
  });

  it("shows no pick for a choice stored as an empty string", () => {
    expect(picksFor(mechanics, { asi_feat: "", mi_spell: [""] }, names)).toEqual([]);
  });

  it("leaves out a value that has not resolved", () => {
    expect(picksFor(mechanics, { mi_spell: ["unknown_spell"] }, names)).toEqual([]);
  });
});

describe("fighting styles", () => {
  const styleChoice = { key: "fighting_style", label: "Fighting Style", pick: { kind: "option" as const, set: "fighting_style" as const }, count: { kind: "per_grant" as const, amount: 1 }, replace_on_level_up: false };
  const styleMechanics = { choices: [styleChoice] } as unknown as FeatureMechanics;

  // Bug caught (#1391): the Fighting Style card showed nothing for a character who had picked Dueling, so it read as unpicked.
  it("shows the stored style by its name on the Fighting Style card, never as its key", () => {
    expect(picksFor(styleMechanics, { fighting_style: ["dueling"] }, names)).toEqual([{ key: "fighting_style", label: "Fighting Style", values: ["Dueling"] }]);
  });

  it("names a stored key by the option a class offers, and shows an unknown one as stored", () => {
    expect(fightingStyleName("great-weapon-fighting")).toBe("Great Weapon Fighting");
    expect(fightingStyleName("homebrew-style")).toBe("homebrew-style");
  });
});

describe("pick ids", () => {
  const choices = { mi_spell: ["srd_srd_shield", UUID], asi_feat: [UUID] };
  it("keeps spell ids out of the feature lookup and feature ids out of the spell one", () => {
    expect(pickIdsOf([mechanics], choices)).toEqual([UUID]);
    expect(spellPickIdsOf([mechanics], choices)).toEqual(["srd_srd_shield", UUID]);
  });
});

describe("pick ids, kept apart", () => {
  const OTHER = "99999999-8888-7777-6666-555555555555";
  it("takes a feature id only from a feature pick and a spell id only from a spell pick", () => {
    const choices = { mi_spell: [OTHER], asi_feat: [UUID] };
    expect(pickIdsOf([mechanics], choices)).toEqual([UUID]);
    expect(spellPickIdsOf([mechanics], choices)).toEqual([OTHER]);
  });
});

describe("grantsPick", () => {
  it("falls back to the stored key for a skill the app has no label for", () => {
    const m = { grants: { skills: ["homebrew_lore"] } } as unknown as FeatureMechanics;
    expect(grantsPick(m)?.values).toEqual(["homebrew_lore"]);
  });

  it("lists skills by label, then tools and languages", () => {
    const m = { grants: { skills: ["arcana", "sleight_of_hand"], tools: ["Thieves' Tools"], languages: ["Draconic"] } } as unknown as FeatureMechanics;
    expect(grantsPick(m)).toEqual({ key: "grants", label: "Proficiency", values: ["Arcana", "Sleight of Hand", "Thieves' Tools", "Draconic"] });
  });

  it("shows nothing for a feature that grants nothing", () => {
    expect(grantsPick({} as FeatureMechanics)).toBeNull();
    expect(grantsPick({ grants: {} } as FeatureMechanics)).toBeNull();
  });
});
