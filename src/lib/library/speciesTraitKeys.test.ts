import { describe, expect, it } from "vitest";
import { libraryTraitKeys } from "./speciesTraitKeys";

describe("libraryTraitKeys", () => {
  // Bug caught: a re-seed that names a trait row differently from the migration that made it finds no row and adds a
  // second one, so every refresh would double a species' traits.
  it("names a trait row as the migration did: the species' record key and the trait's slug", () => {
    expect(libraryTraitKeys("grimoire_2014_firbolg", ["Giant's Heft", "Grove Craft"], []).own).toEqual([
      "grimoire_2014_firbolg_giant_s_heft",
      "grimoire_2014_firbolg_grove_craft",
    ]);
  });

  it("hangs a subrace's traits under the subrace's slug", () => {
    expect(
      libraryTraitKeys("grimoire_2014_elementborn", [], [{ name: "Fire", traitNames: ["Ember Sight"] }]).subraces,
    ).toEqual([["grimoire_2014_elementborn_fire_ember_sight"]]);
  });

  // Bug caught: two traits (or subraces) that slug alike would collide on the official-identity unique index, and the
  // second would overwrite the first row's words.
  it("numbers a name that slugs like an earlier one", () => {
    const keys = libraryTraitKeys(
      "k",
      ["Keen", "keen!", "Keen"],
      [
        { name: "A", traitNames: ["T"] },
        { name: "a", traitNames: ["T"] },
      ],
    );
    expect(keys.own).toEqual(["k_keen", "k_keen_2", "k_keen_3"]);
    expect(keys.subraces).toEqual([["k_a_t"], ["k_a_2_t"]]);
  });

  it("gives a name with no letters a key of its own rather than an empty slug", () => {
    expect(libraryTraitKeys("k", ["???"], []).own).toEqual(["k_trait"]);
  });
});
