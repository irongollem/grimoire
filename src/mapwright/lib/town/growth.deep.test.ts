import { describe, expect, it } from "vitest";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { generateTown } from "@/mapwright/lib/town/generate";
import { GROWTH_STAGES, unpack, type TownSnapshot } from "@/mapwright/lib/town/growth";
import { townFor } from "@/mapwright/lib/town/townMemo";
import type { TownRecipe } from "@/mapwright/public/town";

const own = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null }).town;
/* A painted run grows the unpainted town first, then the painted one: two chances to tell a stage. */
const painted: TownRecipe = { ...own, seed: 8, strokes: [{ id: "s", kind: "water", radius: 60, paths: [[[300, 300], [360, 330]]] }] };

function watched(recipe: TownRecipe) {
  const told: TownSnapshot[] = [];
  const model = generateTown(recipe, (snapshot) => told.push(snapshot));
  return { model, told };
}

describe("a town watched while it grows", () => {
  const plain = watched({ ...own, seed: 7 });
  const brushed = watched(painted);
  // Grown out here, as the others are: a town takes seconds, which a busy machine stretches past a test's limit.
  const unwatched = townFor({ ...own, seed: 7 });

  it("is the town grown without a watcher (bug: a snapshot rounding or sorting what the generator still uses)", () => {
    expect(plain.model).toEqual(unwatched);
  });

  it("tells each stage once, in the order the town is made (bug: a painted run replaying from the land)", () => {
    for (const { told } of [plain, brushed]) expect(told.map((s) => s.stage)).toEqual([...GROWTH_STAGES]);
  });

  it("tells the houses the model has, dated, so a sketch can show a village of them", () => {
    const last = plain.told.at(-1)!;
    expect(unpack(last.houses)).toHaveLength(plain.model.buildings.length);
    expect(last.born).toHaveLength(plain.model.buildings.length);
    const early = plain.told.find((s) => s.stage === "village")!;
    expect(early.born.filter((born) => born < 0.3).length).toBeGreaterThan(0);
    expect(early.born.filter((born) => born > 0.6).length).toBeGreaterThan(0);
  });
});
