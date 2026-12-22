import { describe, expect, it } from "vitest";
import { townOptions } from "@/mapwright/lib/place/inkOptions";
import { momentAt, type Timeline } from "@/mapwright/lib/townYears";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";

const scars = [{ id: "b", kind: "burned", radius: 40, paths: [[[0, 0]]] }];
const recipe = (over: object = {}) => parsePlaceRecipe({ maker: "town", town: { seed: 1 }, scars, ...over })!;
const line: Timeline = { today: 1000, founded: 100, source: "chosen", growth: "steady", since: 900 };
const asked = (of: ReturnType<typeof recipe>, year: number | null) =>
  townOptions(of, { units: "metres", name: "Oakford", past: momentAt(year, line, 2800, of.decline, of.declineCause) });

describe("townOptions and a painted harm", () => {
  it("draws it today, whatever the decline (bug: a burn painted on a whole town never shows, or a window loses it)", () => {
    expect(asked(recipe(), null).scars).toEqual(scars);
    expect(asked(recipe({ decline: "ruined" }), null).scars).toEqual(scars);
  });

  it("draws it in a past year only once the decline had begun (bug: a town looked at before its fire already burned)", () => {
    const fallen = recipe({ decline: "ruined" });
    expect(asked(fallen, 950).scars).toEqual(scars);
    expect(asked(fallen, 500)).not.toHaveProperty("scars");
    expect(asked(recipe(), 500)).not.toHaveProperty("scars");
  });
});
