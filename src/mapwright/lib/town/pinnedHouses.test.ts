/*
 * A house the DM made a place of stands again wherever the town is grown (#1456, "Make this a place"). The model
 * never reads the population, so a house held in the model is held at every population; `townAt` is asked for the
 * moments that matter.
 *
 * Bug: the pin named a house by where it stood, so the first Reroll, slider or paint stroke grew the town differently
 * and the building the child place was made from was gone, or a street ran through it, or a neighbour stood on it.
 */
import { describe, expect, it, vi } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock, lockRing } from "@/mapwright/lib/town/locks";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { blockAround, farChanges, housesUnderRoads, overlappingHouses, recipe, stroke } from "@/mapwright/lib/town/strokeKit";
import { townAt } from "@/mapwright/lib/town/view";
import { houseAt, pinHouse } from "@/mapwright/public/pinHouse";
import type { Building, TownModel, TownPinKind, TownRecipe } from "@/mapwright/public/town";
import type { Pin, Point } from "@/mapwright/public/types";

vi.setConfig({ testTimeout: 180_000 });

const dist = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

/** The house of the town nearest a point that is a plain house with a wing or not, standing early. */
function houseNear(model: TownModel, to: Point, wanted: (b: Building) => boolean = () => true): Building {
  const found = model.buildings
    .filter((b) => b.use === "house" && wanted(b))
    .sort((a, b) => dist(ringCentroid(a.parts[0].ring), to) - dist(ringCentroid(b.parts[0].ring), to))[0];
  if (!found) throw new Error("no such house");
  return found;
}

const SOURCE = 1456;
const source = generateTown(recipe(SOURCE));
const pinOf = (building: Building, id = "h1"): Pin<TownPinKind> => {
  const pin = pinHouse(source, building.id, id, "place-1");
  if (!pin) throw new Error("no pin");
  return pin;
};
const held = houseNear(source, source.centre, (b) => b.parts.length > 1);
const pin = pinOf(held);
const withPins = (seed: number, pins: Pin<TownPinKind>[], over: Partial<TownRecipe> = {}): TownRecipe => ({ ...recipe(seed), pins, ...over });
const standing = (model: TownModel, id = "h1") => model.buildings.find((b) => b.id === `house:${id}`);
const footprint = (b: Building | undefined) => JSON.stringify(b?.parts.map((p) => [p.ring, p.ridge, p.role]));

describe("a pinned house holds through a Reroll and every slider", () => {
  const moves: [string, Partial<TownRecipe>][] = [
    ["the plain town", {}],
    ["sprawl at 0", { sprawl: 0 }],
    ["sprawl at 1", { sprawl: 1 }],
    ["fortification at 1", { fortification: 1 }],
    ["fortification at 0", { fortification: 0 }],
    ["greenery at 1", { greenery: 1 }],
    ["greenery at 0", { greenery: 0 }],
    ["an ordered town", { order: 1 }],
    ["hills", { land: { form: "hills" } }],
    ["a wet land", { land: { wet: 1 } }],
  ];

  it.each([...[7, 99, 21, 13].map((seed) => [`a new seed ${seed}`, seed, {}] as const), ...moves.map(([name, over]) => [name, SOURCE, over] as const)])(
    "%s keeps the footprint, the lot and the id (bug: the generated house vanished with the seed it came from)",
    (_name, seed, over) => {
      const model = generateTown(withPins(seed, [pin], over));
      const house = standing(model);
      expect(footprint(house)).toBe(footprint(held));
      expect(house?.pinned).toBe("h1");
      const lot = model.lots.find((l) => l.id === house?.lot);
      expect(JSON.stringify(lot?.ring)).toBe(JSON.stringify(source.lots.find((l) => l.id === held.lot)?.ring));
      expect(model.notes.filter((n) => n.ref === "h1")).toEqual([]);
    },
  );

  it.each([7, 99])("leaves no generated house on it and no street through it, seed %i", (seed) => {
    const model = generateTown(withPins(seed, [pin]));
    expect(overlappingHouses(model)).toEqual([]);
    expect(housesUnderRoads(model).filter((line) => line.includes("house:h1"))).toEqual([]);
  });

  it("stands from the founding, so a hamlet of 90 souls has it and the town of 20,000 too (bug: dated by the clock, it was 'outside the town' and gone)", () => {
    // The farthest house of the source town, which a small population has not reached.
    const edge = [...source.buildings].sort((a, b) => dist(ringCentroid(b.parts[0].ring), source.centre) - dist(ringCentroid(a.parts[0].ring), source.centre))[0];
    expect(edge.born).toBeGreaterThan(bornForPopulation(600));
    const model = generateTown(withPins(99, [pinOf(edge)]));
    for (const souls of [90, 600, 2800, 20000]) {
      expect(standing(townAt(model, bornForPopulation(souls)))).toBeDefined();
    }
  });

  it("stands at the date its pin gives it when it has one", () => {
    const late = { ...pin, house: { ...pin.house!, born: 0.6 } };
    const model = generateTown(withPins(7, [late]));
    expect(standing(model)?.born).toBe(0.6);
    expect(standing(townAt(model, 0.5))).toBeUndefined();
    expect(standing(townAt(model, 0.7))).toBeDefined();
  });

  it("is fronted by a road of the town: its lot names a road that exists, and that road is drawn from the founding (bug: a house on a road nothing drew)", () => {
    const model = generateTown(withPins(7, [pin]));
    const house = standing(model)!;
    const lot = model.lots.find((l) => l.id === house.lot)!;
    const road = model.roads.find((r) => r.id === lot.road);
    expect(road).toBeDefined();
    expect(Math.min(...(road!.fronted ?? [2]))).toBe(0);
  });
});

describe("a pinned house beyond the town", () => {
  const plain = generateTown(recipe(7));
  /** The roads as the town laid them: a street a pinned house stands on is drawn from the founding by design, so not its `fronted`. */
  const streets = (model: TownModel) => JSON.stringify(model.roads.map(({ fronted: _fronted, ...road }) => road));
  /**
   * A house of the 1,456 town moved 2,500 m east and 300 m north of where it stood, 430 m from the nearest street and house of the 7 town, so to the lock
   * machinery it is a stranded block, which would grow the town toward it (17 houses and 2 streets differ).
   */
  const farPin = (): Pin<TownPinKind> => {
    const far = pinHouse(source, source.buildings[900].id, "h1", "place-1")!;
    const [dx, dy] = [2500, -300];
    const moved = ([x, y]: Point): Point => [x + dx, y + dy];
    return { ...far, x: far.x + dx, y: far.y + dy, house: { ...far.house!, parts: far.house!.parts.map((q) => ({ ...q, ring: q.ring.map(moved), ridge: q.ridge.map(moved) as [Point, Point] })), lot: { ring: far.house!.lot.ring.map(moved), frontage: far.house!.lot.frontage.map(moved) as [Point, Point] } } };
  };

  it("stands alone and moves nothing of the town: no road is sited to it, no street grows toward it (bug: a lock far out is a stranded block, and the town is grown again round it)", () => {
    const model = generateTown(withPins(7, [farPin()]));
    expect(standing(model)).toBeDefined();
    expect(streets(model)).toBe(streets(plain));
    // Far from every street it fronts none, so no street is drawn from the founding for it (bug: it fronted the nearest, however far).
    expect(JSON.stringify(model.roads.map((r) => r.fronted))).toBe(JSON.stringify(plain.roads.map((r) => r.fronted)));
    expect(model.buildings.filter((b) => b.pinned === undefined)).toEqual(plain.buildings);
  });

  it("is no stranded block when the town is painted: it stands alone and the baseline is not grown round it (bug: the painted run sited roads to a house the plain town left alone)", () => {
    const mark = stroke(7, "water", 25, [280, -200], [300, -185]);
    const far = farPin();
    const model = generateTown({ ...withPins(7, [far]), strokes: [mark] });
    const bare = generateTown({ ...recipe(7), strokes: [mark] });
    expect(standing(model)).toBeDefined();
    expect(streets(model)).toBe(streets(bare));
    expect(model.buildings.filter((b) => b.pinned === undefined)).toEqual(bare.buildings);
    expect(model.notes.filter((n) => n.ref.includes("h1"))).toEqual([]);
  });
});

describe("two pins on one house", () => {
  it("stand it once and note the second (bug: two buildings on one lot)", () => {
    const model = generateTown(withPins(7, [pin, { ...pin, id: "h2", locationId: "place-2" }]));
    expect(model.buildings.filter((b) => b.pinned !== undefined).map((b) => b.id)).toEqual(["house:h1"]);
    expect(model.notes).toContainEqual({ kind: "house-unplaced", ref: "h2" });
  });

  it("stand two neighbouring houses both", () => {
    const next = houseNear(source, ringCentroid(held.parts[0].ring), (b) => b.id !== held.id);
    const model = generateTown(withPins(7, [pin, pinOf(next, "h2")]));
    expect(model.buildings.filter((b) => b.pinned !== undefined).map((b) => b.id).sort()).toEqual(["house:h1", "house:h2"]);
  });
});

describe("a house that cannot stand", () => {
  it("in a pond the DM painted is noted and left out, not drawn in the water (bug: a house on the water)", () => {
    const pond = { id: "pond", kind: "water" as const, radius: 30, paths: [[[pin.x, pin.y] as Point]] };
    const model = generateTown({ ...withPins(7, [pin]), strokes: [pond] });
    expect(standing(model)).toBeUndefined();
    expect(model.notes).toContainEqual({ kind: "house-in-water", ref: "h1" });
  });

  it("in a locked block is left to the lock and noted (bug: the pin tears a hole in the lock)", () => {
    const lockSource = generateTown(recipe(5));
    const lock = lockBlock(lockSource, blockAround(lockSource, 2800));
    expect(lock.buildings.length).toBeGreaterThan(0);
    const there = pinHouse(lockSource, lock.buildings[0].id, "l1")!;
    const model = generateTown({ ...withPins(5, [there]), locks: [lock] });
    expect(model.notes).toContainEqual({ kind: "house-in-lock", ref: "l1" });
    expect(standing(model, "l1")).toBeUndefined();
    expect(model.buildings.some((b) => b.id === lock.buildings[0].id)).toBe(true);
  });
});

describe("a lock taken from a town with a pinned house", () => {
  it("holds the house as its own, with no note from the pin (bug: pin and lock both claiming one ground)", () => {
    const withHouse = generateTown(withPins(7, [pin]));
    const at = standing(withHouse)!.parts[0].ring;
    const lock = lockRing(withHouse, "round-h1", [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]): Point => [ringCentroid(at)[0] + dx * 30, ringCentroid(at)[1] + dy * 30]));
    expect(lock.buildings.map((b) => b.id)).toContain("house:h1");
    const again = generateTown({ ...withPins(7, [pin]), locks: [lock] });
    expect(again.notes.filter((n) => n.ref === "h1")).toEqual([]);
    expect(again.buildings.filter((b) => b.id === "house:h1")).toHaveLength(1);
    expect(footprint(standing(again))).toBe(footprint(held));
  });
});

describe("a stroke far from a pinned house", () => {
  it.each([7, 99])("moves nothing beyond its reach and not the house, seed %i (bug: the pinned house made the baseline non-local)", (seed) => {
    const marks = [stroke(seed, "water", 25, [280, -200], [300, -185])];
    const base = generateTown(withPins(seed, [pin]));
    const painted = generateTown({ ...withPins(seed, [pin]), strokes: marks });
    expect(painted).not.toEqual(base);
    expect(footprint(standing(painted))).toBe(footprint(standing(base)));
    for (const souls of [600, 2600, 20000]) expect(farChanges(base, painted, marks, bornForPopulation(souls))).toEqual([]);
  });
});

describe("houseAt and pinHouse", () => {
  it("find the house a tap is on and make the pin back (bug: a tap on a wing found nothing)", () => {
    const wing = held.parts[1];
    expect(houseAt(source, ringCentroid(wing.ring))?.id).toBe(held.id);
    expect(houseAt(source, ringCentroid(held.parts[0].ring))?.id).toBe(held.id);
    expect(pinOf(held).x).toBe(ringCentroid(held.parts[0].ring)[0]);
  });

  it("find nothing in the open, and not a house the year has not built yet (bug: a tap on bare ground chose the nearest house)", () => {
    expect(houseAt(source, [source.bounds.x0 + 1, source.bounds.y0 + 1])).toBeUndefined();
    expect(houseAt(source, ringCentroid(held.parts[0].ring), held.born - 0.01)).toBeUndefined();
  });

  it("make no pin for a house already pinned or one that is not there", () => {
    const model = generateTown(withPins(7, [pin]));
    expect(pinHouse(model, "house:h1", "again")).toBeNull();
    expect(pinHouse(model, "nope", "x")).toBeNull();
  });
});
