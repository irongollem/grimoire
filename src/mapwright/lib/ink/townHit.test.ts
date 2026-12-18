import { describe, expect, it } from "vitest";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { hitTown } from "@/mapwright/lib/ink/townHit";
import type { Building, Landmark, TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const square = (x: number, y: number, side = 10): Point[] => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
];

const part = (ring: Point[], born = 0) => ({ born, ring, ridge: [ring[0], ring[1]] as [Point, Point], role: "house" });

const house = (id: string, x: number, born = 0, wing?: Point[]): Building => ({
  id,
  born,
  lot: "lot",
  use: "house",
  zone: "core",
  shade: 0,
  parts: [part(square(x, 0), born), ...(wing ? [part(wing, born)] : [])],
});

/** A temple that is a shrine at x = 100 from 0.2, and a bigger building from 0.6. */
const temple: Landmark = {
  id: "temple",
  kind: "temple",
  at: [105.04, 4.96],
  angle: 0,
  radius: 12,
  pin: null,
  stages: [
    { born: 0.2, form: "shrine", parts: [part(square(100, 0))] },
    { born: 0.6, form: "temple", parts: [part(square(100, 0, 20))] },
  ],
};

function town(buildings: Building[], landmarks: Landmark[] = [temple]): TownModel {
  return {
    ...testTown(),
    lots: [{ ...testTown().lots[0], id: "lot" }],
    buildings,
    landmarks,
    labels: [
      {
        id: "landmark:temple",
        kind: "landmark",
        ref: "temple",
        texts: [
          { born: 0.2, text: "Shrine of Ione" },
          { born: 0.6, text: "Temple of Ione" },
        ],
        at: temple.at,
        along: null,
        priority: 60,
        span: null,
      },
    ],
  };
}

describe("hitTown", () => {
  it("takes a house by any of its parts, its pin in the middle of the house itself", () => {
    // Bug: only parts[0] tested, so a wing is dead to the tap; or the pin put amid house and wing together.
    const model = town([house("a", 0.02, 0, square(30, 0))]);
    expect(hitTown(model, 1, [35, 5], 0)).toEqual({
      kind: "house",
      id: "a",
      landmark: null,
      name: null,
      at: [5, 5],
      rings: [square(0.02, 0), square(30, 0)],
      house: expect.objectContaining({ kind: "house", x: 5.02, y: 5 }),
    });
  });

  it("finds nothing that is not yet built (bug: an empty field becomes a house of the grown town)", () => {
    const model = town([house("a", 0, 0.5)]);
    expect(hitTown(model, 0.4, [5, 5], 1)).toBeNull();
    expect(hitTown(model, 0.1, [105, 5], 1)).toBeNull();
    expect(hitTown(model, 0.5, [5, 5], 1)?.id).toBe("a");
  });

  it("answers a landmark as it stands then: its outline, its name, its pin to the tenth of a metre", () => {
    // Bug: the last stage or the first name taken whatever the moment.
    const model = town([]);
    expect(hitTown(model, 0.3, [115, 15], 0)).toBeNull();
    expect(hitTown(model, 0.3, [105, 5], 0)).toEqual({
      kind: "landmark",
      id: "temple",
      landmark: "temple",
      name: "Shrine of Ione",
      at: [105, 5],
      rings: [square(100, 0)],
      angle: 0,
    });
    expect(hitTown(model, 0.7, [115, 15], 0)?.name).toBe("Temple of Ione");
  });

  it("answers a pinned house with its pin and offers no second one (bug: two places on one house)", () => {
    const model = town([{ ...house("house:h1", 0), pinned: "h1" }]);
    expect(hitTown(model, 1, [5, 5], 0)).toMatchObject({ pinned: "h1" });
    expect(hitTown(model, 1, [5, 5], 0)).not.toHaveProperty("house");
  });

  it("gives a landmark the tap where a house overlaps it (bug: the temple cannot be taken)", () => {
    const model = town([house("a", 100)]);
    expect(hitTown(model, 1, [105, 5], 2)?.id).toBe("temple");
  });

  it("takes the house tapped on over a landmark beside it (bug: a landmark swallows its neighbours)", () => {
    const model = town([house("a", 89)]);
    expect(hitTown(model, 1, [98, 5], 5)?.id).toBe("a");
  });

  it("reaches as far as the slop to the nearest footprint, and no farther", () => {
    // Bug: a near miss on a small roof does nothing; a tap on open ground takes a house far off; or the first
    // house within reach taken instead of the nearest.
    const model = town([house("far", 0), house("near", 16)]);
    expect(hitTown(model, 1, [14, 5], 5)?.id).toBe("near");
    expect(hitTown(model, 1, [31, 5], 5)?.id).toBe("near");
    expect(hitTown(model, 1, [31.1, 5], 5)).toBeNull();
  });
});
