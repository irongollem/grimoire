import { describe, expect, it } from "vitest";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import { fixedFeatSpells } from "./useLevelUpFeatures";

const granted = (kind: "feat" | "class", via?: "level") => ({
  feature: { id: `${kind}1`, name: `${kind} feature` },
  grant: kind === "feat" ? { kind, via } : { kind },
  mechanics: { grants: { spells: [{ spell_id: "misty_step" }] } },
}) as unknown as GrantedFeature;

describe("fixedFeatSpells", () => {
  // Bug caught: a class feature's fixed spell was written by the wizard and again by the server's sync, putting two copies on the sheet.
  it("leaves a class feature's fixed spells to the server", () => {
    expect(fixedFeatSpells([granted("class")], () => undefined)).toEqual([]);
  });

  // Bug caught: dropping every fixed spell also dropped a feat's, which nothing else writes.
  it("still writes a feat's fixed spells, with the ability it was taken with", () => {
    expect(fixedFeatSpells([granted("class"), granted("feat", "level")], () => "wis")).toEqual([
      { featureName: "feat feature", sourceType: "feat", spells: [{ spell_id: "misty_step" }], featAbilityChoice: "wis" },
    ]);
  });
});
