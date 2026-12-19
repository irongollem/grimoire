/*
 * What the pinned-house tests share (#1456): the town the house is taken from, the pin, and how to find it again.
 */

import { townFor } from "@/mapwright/lib/town/townMemo";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { recipe } from "@/mapwright/lib/town/strokeKit";
import { pinHouse } from "@/mapwright/public/pinHouse";
import type { Building, TownModel, TownPinKind, TownRecipe } from "@/mapwright/public/town";
import type { Pin, Point } from "@/mapwright/public/types";

export const dist = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

/** The house of the town nearest a point that is a plain house with a wing or not, standing early. */
export function houseNear(model: TownModel, to: Point, wanted: (b: Building) => boolean = () => true): Building {
  const found = model.buildings
    .filter((b) => b.use === "house" && wanted(b))
    .sort((a, b) => dist(ringCentroid(a.parts[0].ring), to) - dist(ringCentroid(b.parts[0].ring), to))[0];
  if (!found) throw new Error("no such house");
  return found;
}

export const SOURCE = 1456;

export const source = townFor(recipe(SOURCE));

export const pinOf = (building: Building, id = "h1"): Pin<TownPinKind> => {
  const pin = pinHouse(source, building.id, id, "place-1");
  if (!pin) throw new Error("no pin");
  return pin;
};

export const held = houseNear(source, source.centre, (b) => b.parts.length > 1);

export const pin = pinOf(held);

export const withPins = (seed: number, pins: Pin<TownPinKind>[], over: Partial<TownRecipe> = {}): TownRecipe => ({ ...recipe(seed), pins, ...over });

export const standing = (model: TownModel, id = "h1") => model.buildings.find((b) => b.id === `house:${id}`);

export const footprint = (b: Building | undefined) => JSON.stringify(b?.parts.map((p) => [p.ring, p.ridge, p.role]));
