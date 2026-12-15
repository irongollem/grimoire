import { describe, expect, it } from "vitest";
import { DEFAULT_FACTIONS } from "@/types/encounter.types";
import { toSurprise } from "./surprise";

describe("toSurprise", () => {
  const cultists = { id: "cult", name: "Cultists", color: "#000000", hostile_to: ["players"] };
  const combatants = ["players", "ally", "enemy", "cult", "neutral"].map((faction_id) => ({ instance_id: faction_id, faction_id }));
  const factions = [...DEFAULT_FACTIONS, cultists];

  // app convention (#1437): neutrals are on neither side.
  it.each([
    ["party", ["players", "ally"]],
    ["enemies", ["enemy", "cult"]],
  ] as const)("surprises only the %s side", (side, expected) => {
    expect(toSurprise(combatants, factions, [side])).toEqual(expected);
  });

  it("leaves out whoever is already marked, so marking never lifts the DM's mark", () => {
    const marked = [{ instance_id: "a", faction_id: "enemy", surprised: true }, { instance_id: "b", faction_id: "enemy" }];
    expect(toSurprise(marked, factions, ["enemies"])).toEqual(["b"]);
  });
});
