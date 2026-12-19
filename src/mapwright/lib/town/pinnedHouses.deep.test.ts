/*
 * A house the DM made a place of stands again wherever the town is grown (#1456, "Make this a place"). The model
 * never reads the population, so a house held in the model is held at every population; `townAt` is asked for the
 * moments that matter.
 *
 * Bug: the pin named a house by where it stood, so the first Reroll, slider or paint stroke grew the town differently
 * and the building the child place was made from was gone, or a street ran through it, or a neighbour stood on it.
 */

import { describe, expect, it, vi } from "vitest";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { housesUnderRoads, overlappingHouses, recipe, stroke } from "@/mapwright/lib/town/strokeKit";
import { townAt } from "@/mapwright/lib/town/view";
import { houseAt, pinHouse } from "@/mapwright/public/pinHouse";
import type { TownModel, TownPinKind } from "@/mapwright/public/town";
import type { Pin, Point } from "@/mapwright/public/types";
import { dist, SOURCE, source, pinOf, held, pin, withPins, standing, footprint } from "@/mapwright/lib/town/pinnedKit";

vi.setConfig({ testTimeout: 60_000 });

describe("a pinned house holds through a Reroll and every slider", () => {
  it.each([
    ["a new seed 7", 7, {}],
    ["sprawl at 0", SOURCE, { sprawl: 0 }],
    ["hills", SOURCE, { land: { form: "hills" as const } }],
  ] as const)(
    "%s keeps the footprint, the lot and the id (bug: the generated house vanished with the seed it came from)",
    (_name, seed, over) => {
      const model = townFor(withPins(seed, [pin], over));
      const house = standing(model);
      expect(footprint(house)).toBe(footprint(held));
      expect(house?.pinned).toBe("h1");
      const lot = model.lots.find((l) => l.id === house?.lot);
      expect(JSON.stringify(lot?.ring)).toBe(JSON.stringify(source.lots.find((l) => l.id === held.lot)?.ring));
      expect(model.notes.filter((n) => n.ref === "h1")).toEqual([]);
    },
  );

  it.each([7])("leaves no generated house on it and no street through it, seed %i", (seed) => {
    const model = townFor(withPins(seed, [pin]));
    expect(overlappingHouses(model)).toEqual([]);
    expect(housesUnderRoads(model).filter((line) => line.includes("house:h1"))).toEqual([]);
  });

  it("stands from the founding, so a hamlet of 90 souls has it and the town of 20,000 too (bug: dated by the clock, it was 'outside the town' and gone)", () => {
    // The farthest house of the source town, which a small population has not reached.
    const edge = [...source.buildings].sort((a, b) => dist(ringCentroid(b.parts[0].ring), source.centre) - dist(ringCentroid(a.parts[0].ring), source.centre))[0];
    expect(edge.born).toBeGreaterThan(bornForPopulation(600));
    const model = townFor(withPins(99, [pinOf(edge)]));
    for (const souls of [90, 600, 2800, 20000]) {
      expect(standing(townAt(model, bornForPopulation(souls)))).toBeDefined();
    }
  });

  it("stands at the date its pin gives it when it has one", () => {
    const late = { ...pin, house: { ...pin.house!, born: 0.6 } };
    const model = townFor(withPins(7, [late]));
    expect(standing(model)?.born).toBe(0.6);
    expect(standing(townAt(model, 0.5))).toBeUndefined();
    expect(standing(townAt(model, 0.7))).toBeDefined();
  });

  it("is fronted by a road of the town: its lot names a road that exists, and that road is drawn from the founding (bug: a house on a road nothing drew)", () => {
    const model = townFor(withPins(7, [pin]));
    const house = standing(model)!;
    const lot = model.lots.find((l) => l.id === house.lot)!;
    const road = model.roads.find((r) => r.id === lot.road);
    expect(road).toBeDefined();
    expect(Math.min(...(road!.fronted ?? [2]))).toBe(0);
  });
});

describe("a pinned house beyond the town", () => {
  const plain = townFor(recipe(7));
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
    const model = townFor(withPins(7, [farPin()]));
    expect(standing(model)).toBeDefined();
    expect(streets(model)).toBe(streets(plain));
    // Far from every street it fronts none, so no street is drawn from the founding for it (bug: it fronted the nearest, however far).
    expect(JSON.stringify(model.roads.map((r) => r.fronted))).toBe(JSON.stringify(plain.roads.map((r) => r.fronted)));
    expect(model.buildings.filter((b) => b.pinned === undefined)).toEqual(plain.buildings);
  });

  it("is no stranded block when the town is painted: it stands alone and the baseline is not grown round it (bug: the painted run sited roads to a house the plain town left alone)", () => {
    const mark = stroke(7, "water", 25, [280, -200], [300, -185]);
    const far = farPin();
    const model = townFor({ ...withPins(7, [far]), strokes: [mark] });
    const bare = townFor({ ...recipe(7), strokes: [mark] });
    expect(standing(model)).toBeDefined();
    expect(streets(model)).toBe(streets(bare));
    expect(model.buildings.filter((b) => b.pinned === undefined)).toEqual(bare.buildings);
    expect(model.notes.filter((n) => n.ref.includes("h1"))).toEqual([]);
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
    const model = townFor(withPins(7, [pin]));
    expect(pinHouse(model, "house:h1", "again")).toBeNull();
    expect(pinHouse(model, "nope", "x")).toBeNull();
  });
});
