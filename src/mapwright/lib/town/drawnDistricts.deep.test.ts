import { describe, expect, it, vi } from "vitest";
import { circle, drawnTown, plainTown, recipeOf } from "@/mapwright/lib/town/drawnWardKit";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { generateTown } from "@/mapwright/lib/town/generate";
import type { Label, TownModel } from "@/mapwright/public/town";
import type { DrawnDistrict, Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const SEEDS = [1456, 7];

const district = (id: string, name: string, ring: Point[]): DrawnDistrict => ({ id, name, ring });
const labelOf = (town: TownModel, id: string): Label | undefined => town.labels.find((l) => l.id === `district:drawn:${id}`);
const textOf = (label: Label) => label.texts[label.texts.length - 1].text;
const inside = (ring: Point[], lot: { ring: Point[] }) => {
  const [x, y] = ringCentroid(lot.ring);
  return pointInRing(ring, x, y);
};
/** A ring of `radius` metres round a spot `off` from the town's centre. */
const ringRound = (town: TownModel, radius: number, off: Point = [0, 0]): Point[] => circle([town.centre[0] + off[0], town.centre[1] + off[1]], radius);

describe("a drawn district", { timeout: 60_000 }, () => {
  it.each(SEEDS)("bounds a ward: the lots whose centres are inside are its, the rest keep theirs (seed %i)", (seed) => {
    // Bug: the ward bounds ignored, or a lot outside taken into the district.
    const plain = plainTown(seed);
    const ring = ringRound(plain, 140, [120, 0]);
    const town = drawnTown(seed, { districts: [district("d1", "Dyers' Row", ring)] });
    const was = new Map(plain.lots.map((l) => [l.id, l.ward]));
    const within = town.lots.filter((l) => inside(ring, l));
    expect(within.length).toBeGreaterThan(5);
    for (const lot of town.lots) {
      if (inside(ring, lot)) expect(lot.ward).toBe("dist-d1");
      else expect(lot.ward).toBe(was.get(lot.id));
    }
    expect(town.wards.find((w) => w.id === "dist-d1")?.born).toBe(Math.min(...within.map((l) => l.born)));
  });

  it("is named by the DM, from its first houses, and the name is a label of the district's own", () => {
    // Bug: the drawn name lost, or overridden by a generated one.
    const plain = plainTown(1456);
    const town = drawnTown(1456, { districts: [district("d1", "Dyers' Row", ringRound(plain, 140, [120, 0]))] });
    const label = labelOf(town, "d1");
    expect(label?.kind).toBe("district");
    expect(label?.ref).toBe("dist-d1");
    expect(label && textOf(label)).toBe("Dyers' Row");
    expect(label?.texts[0].born).toBe(Math.min(...town.lots.filter((l) => l.ward === "dist-d1").map((l) => l.born)));
  });

  it("is printed once: a generated ward that would print its name takes another", () => {
    // Bug: a name printed twice on the town.
    const plain = plainTown(1456);
    const generated = plain.labels.filter((l) => /^district:(temple|castle|docks|crafts|slums|suburb):/.test(l.id));
    expect(generated.length).toBeGreaterThan(0);
    const taken = textOf(generated[0]);
    const town = drawnTown(1456, { districts: [district("d1", taken, ringRound(plain, 140, [120, 0]))] });
    const printed = town.labels.filter((l) => l.kind === "district").map(textOf);
    expect(printed.filter((t) => t.toLowerCase() === taken.toLowerCase())).toHaveLength(1);
    expect(textOf(labelOf(town, "d1") as Label)).toBe(taken);
  });

  it("is named once when two are drawn with one name: the earlier keeps it", () => {
    // Bug: two districts printing the same name.
    const plain = plainTown(1456);
    const town = drawnTown(1456, {
      districts: [district("d1", "The Shambles", ringRound(plain, 120, [120, 0])), district("d2", "the shambles", ringRound(plain, 120, [-130, 0]))],
    });
    expect(labelOf(town, "d1")).toBeDefined();
    expect(labelOf(town, "d2")).toBeUndefined();
  });

  it("has no name before it has houses", () => {
    // Bug: a name printed over empty country.
    const plain = plainTown(1456);
    const town = drawnTown(1456, { districts: [district("far", "Nowhere", circle([plain.centre[0] + 3000, plain.centre[1]], 100))] });
    expect(town.wards.some((w) => w.id === "dist-far")).toBe(false);
    expect(labelOf(town, "far")).toBeUndefined();
  });

  it("gives an overlapping lot to the district earlier in the list", () => {
    // Bug: the later district taking the lots of the earlier.
    const plain = plainTown(1456);
    const a = ringRound(plain, 140, [120, 0]);
    const b = ringRound(plain, 140, [180, 0]);
    const town = drawnTown(1456, { districts: [district("a", "Alpha", a), district("b", "Beta", b)] });
    for (const lot of town.lots) {
      if (inside(a, lot)) expect(lot.ward).toBe("dist-a");
      else if (inside(b, lot)) expect(lot.ward).toBe("dist-b");
    }
    expect(town.lots.some((l) => l.ward === "dist-b")).toBe(true);
  });

  it("is outranked by the DM's own edit of its label", () => {
    // Bug: a name the DM typed over the district's label lost to the one drawn with it.
    const plain = plainTown(1456);
    const recipe = recipeOf(1456, {
      drawn: { roads: [], walls: [], bridges: [], districts: [district("d1", "Dyers' Row", ringRound(plain, 140, [120, 0]))] },
      names: { "district:drawn:d1": "Mine" },
    });
    const label = labelOf(generateTown(recipe), "d1");
    expect(label?.texts.every((t) => t.text === "Mine")).toBe(true);
  });

  it("changes nothing of the town but wards and the district labels", () => {
    // Bug: a district that reaches beyond its ring, into the roads, houses or the other labels.
    const plain = plainTown(1456);
    const town = drawnTown(1456, { districts: [district("d1", "Dyers' Row", ringRound(plain, 140, [120, 0]))] });
    expect(JSON.stringify(town.roads)).toBe(JSON.stringify(plain.roads));
    // The same houses, each as it was (the model lists them in a ward-dependent order, so they are told by id).
    const byId = (model: TownModel) => new Map(model.buildings.map((b) => [b.id, JSON.stringify(b)]));
    expect(byId(town)).toEqual(byId(plain));
    const before = new Map(plain.labels.map((l) => [l.id, JSON.stringify(l)]));
    for (const label of town.labels) if (label.kind !== "district") expect(JSON.stringify(label)).toBe(before.get(label.id));
  });
});
