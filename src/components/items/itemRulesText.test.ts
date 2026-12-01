import { describe, expect, it } from "vitest";
import { itemEffectLines } from "./itemRulesText";

describe("itemEffectLines: a weapon's magic", () => {
  // Bug caught: the sheet showing nothing for a +1 weapon, so a player could not read what the item does.
  it("joins an equal attack and damage bonus into one line", () => {
    expect(itemEffectLines({ mechanics: { weapon: { attack: 1, damage: 1 } } })).toEqual(["+1 to attack and damage rolls"]);
  });

  // Bug caught: an attack-only bonus described as "attack and damage".
  it("says which roll a lone bonus is for, and signs a penalty", () => {
    expect(itemEffectLines({ mechanics: { weapon: { attack: 2 } } })).toEqual(["+2 to attack rolls"]);
    expect(itemEffectLines({ mechanics: { weapon: { attack: 1, damage: -1 } } })).toEqual(["+1 to attack rolls", "-1 to damage rolls"]);
  });

  // Bug caught: extra damage that is a choice, limited, or on a 20 reading as if it always applied.
  it("describes magical damage, a wider crit and each kind of extra damage", () => {
    const lines = itemEffectLines({
      mechanics: {
        weapon: {
          magical: true,
          crit_from: 19,
          extra: [
            { label: "Flames", dice: "2d6", type: "fire", choice: true },
            { label: "Bane", dice: "3d6", against: ["dragon"] },
            { label: "Vicious", dice: "14", type: "slashing", on: "natural_20" },
          ],
        },
      },
    });
    expect(lines).toEqual([
      "Magical damage",
      "Critical hit on 19 or 20",
      "Flames: 2d6 fire damage (when you choose)",
      "Bane: 3d6 damage against dragons",
      "Vicious: 14 slashing damage on a natural 20",
    ]);
  });

  // Bug caught: weapon magic replacing the passive lines instead of joining them.
  it("keeps the passive effects", () => {
    expect(itemEffectLines({ mechanics: { weapon: { magical: true } } })).toEqual(["Magical damage"]);
    expect(itemEffectLines({ mechanics: {} })).toEqual([]);
  });
});
