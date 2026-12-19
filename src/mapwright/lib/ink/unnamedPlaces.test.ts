import { describe, expect, it } from "vitest";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { unnamedPlaces } from "@/mapwright/lib/ink/unnamedPlaces";
import type { TownModel, TownRecipe } from "@/mapwright/public/town";

function pinnedTown(): TownModel {
  const town = testTown();
  const temple = town.landmarks[0];
  return {
    ...town,
    landmarks: [
      { ...temple, id: "mine", pin: "p" },
      { ...temple, id: "other", pin: null },
    ],
    labels: [
      ...town.labels.filter((label) => label.kind !== "landmark"),
      ...["mine", "other"].map((ref) => ({ id: ref, ref, kind: "landmark" as const, priority: 60, at: temple.at, along: null, span: null, texts: [{ born: 0, text: ref }] })),
      // A street that happens to share the landmark's ref is not the landmark's name.
      { id: "s", ref: "mine", kind: "street" as const, priority: 50, at: null, along: null, span: null, texts: [{ born: 0, text: "Way" }] },
    ],
  };
}

const pin = (locationId?: string): TownRecipe["pins"] => [{ id: "p", kind: "temple", x: 0, y: 0, locationId }];
const names = (model: TownModel) => model.labels.filter((l) => l.ref === "mine" || l.ref === "other").map((l) => l.id);

describe("unnamedPlaces", () => {
  it("drops the name of the landmark pinned as a place and no other, leaving the kept model whole", () => {
    // Bug: an unrevealed place named on the players' picture; or the cached model losing the name for good.
    const model = pinnedTown();
    expect(names(unnamedPlaces(model, pin("place-1")))).toEqual(["other", "s"]);
    expect(names(model)).toEqual(["mine", "other", "s"]);
  });

  it("keeps the name under a pin that is no place (bug: every pinned landmark goes nameless)", () => {
    const model = pinnedTown();
    expect(names(unnamedPlaces(model, pin()))).toEqual(["mine", "other", "s"]);
  });

  it("answers the same model for the same places (bug: the renderer indexes the town anew on every picture)", () => {
    const model = pinnedTown();
    expect(unnamedPlaces(model, pin("place-1"))).toBe(unnamedPlaces(model, pin("place-1")));
    expect(unnamedPlaces(model, pin())).toBe(model);
  });
});
