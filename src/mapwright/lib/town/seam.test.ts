import { describe, expect, it } from "vitest";
import { clearSeam } from "@/mapwright/lib/town/seam";
import type { RawBuilding, RawLot, RawRoad } from "@/mapwright/lib/town/stageTypes";
import type { Point } from "@/mapwright/public/types";

const house = (id: string, x: number, y = 0, size = 10): RawBuilding =>
  ({ id, lot: `l${id}`, born: 0.3, parts: [{ ring: [[x, y], [x + size, y], [x + size, y + size], [x, y + size]], born: 0.3 }] }) as unknown as RawBuilding;
const lot = (id: string): RawLot => ({ id: `l${id}` }) as unknown as RawLot;
const road = (id: string, points: Point[]): RawRoad => ({ id, way: id, kind: "street", points, raw: points.map(() => 0.5), stem: null });

function seam(buildings: RawBuilding[], painted: string[], roads: RawRoad[] = []) {
  return clearSeam({ buildings, lots: buildings.map((b) => lot(b.id)), fromPainted: new Set(painted) }, roads);
}

describe("the seam of the baseline's houses and the painted run's", () => {
  it("drops the baseline's house that a painted one stands on, with its lot, and keeps the painted one", () => {
    // Bug: a baseline house and a painted house built over one another at the seam (up to 5 pairs a town).
    const out = seam([house("plain", 0), house("paint", 5), house("clear", 100)], ["paint"]);
    expect(out.buildings.map((b) => b.id)).toEqual(["paint", "clear"]);
    expect(out.lots.map((l) => l.id)).toEqual(["lpaint", "lclear"]);
  });

  it("lets terraced houses share a wall", () => {
    // Bug: neighbours that only touch dropped as overlapping, so a terrace is eaten at the seam.
    const out = seam([house("plain", 0), house("paint", 10)], ["paint"]);
    expect(out.buildings).toHaveLength(2);
  });

  it("drops a house a road runs through, of either ground, and not one the road runs beside", () => {
    // Bug: a woven street across a house (up to 2 a town, 92 to 103 m past the brush).
    const through = road("t", [[-20, 5], [30, 5]]);
    const out = seam([house("plain", 0), house("paint", 100), house("beside", 0, 20)], ["paint"], [through, road("u", [[90, 5], [130, 5]])]);
    expect(out.buildings.map((b) => b.id)).toEqual(["beside"]);
  });

  it("drops a house a road ends inside", () => {
    // Bug: only crossings counted, so a street that stops in a house stood.
    expect(seam([house("plain", 0)], [], [road("t", [[-20, 5], [5, 5]])]).buildings).toEqual([]);
  });

  it("looks at the wings of a house as well as its main part", () => {
    const wing = house("plain", 0);
    wing.parts.push({ ring: [[30, 0], [40, 0], [40, 10], [30, 10]], born: 0.3 } as RawBuilding["parts"][number]);
    expect(seam([wing], [], [road("t", [[35, -10], [35, 20]])]).buildings).toEqual([]);
  });

  it("leaves a clean seam as it was", () => {
    const buildings = [house("plain", 0), house("paint", 50)];
    expect(seam(buildings, ["paint"], [road("t", [[-20, 30], [80, 30]])]).buildings).toEqual(buildings);
  });
});
