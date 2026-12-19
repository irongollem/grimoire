import { describe, expect, it, vi } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { lockBlock, wallsIn } from "@/mapwright/lib/town/locks";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { importableRecipe, parsePlaceRecipe } from "@/mapwright/public/placeRecipe";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const base = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const withTown = (over: Record<string, unknown>) => ({ ...base, town: { ...base.town, ...over } });
const townOf = (over: Record<string, unknown>) => parsePlaceRecipe(withTown(over))!.town;

describe("a recipe from a file is bounded before the generator sees it (#1456)", () => {
  it("pulls numbers into range (bug: a huge population or slider hangs the tab)", () => {
    const town = townOf({ population: 1e12, sprawl: 50, greenery: -3, order: 9, seed: 1e30 });
    expect(town.population).toBeLessThanOrEqual(200_000);
    expect([town.sprawl, town.greenery, town.order]).toEqual([1, 0, 1]);
    expect(town.seed).toBe(4_294_967_295);
  });

  it("drops what lies far off the sheet (bug: a grid sized from one stray point runs out of memory)", () => {
    const town = townOf({
      pins: [{ id: "a", kind: "market", x: 1e9, y: 0 }],
      strokes: [{ id: "s", kind: "water", radius: 20, paths: [[[0, 1e9]]] }, { id: "t", kind: "water", radius: 1e9, paths: [[[0, 0]]] }],
      site: { rivers: [{ enter: [-1e9, 0], leave: [0, 0], width: 10 }], coast: { points: [[1e9, 0], [0, 0]] } },
    });
    expect(town.pins).toEqual([]);
    expect(town.strokes).toEqual([]);
    expect(town.site).toEqual({ rivers: [], coast: { points: [[0, 0]] } });
  });

  it("caps every list", () => {
    const pins = Array.from({ length: 2000 }, (_, i) => ({ id: `${i}`, kind: "market", x: 0, y: 0 }));
    const paths = Array.from({ length: 4 }, () => Array.from({ length: 500 }, () => [0, 0]));
    const stroke = { id: "s", kind: "water", radius: 5, paths };
    const strokes = Array.from({ length: 12 }, (_, i) => ({ ...stroke, id: `s${i}` }));
    const town = townOf({ pins, strokes, names: { a: "x".repeat(10_000) } });
    expect(town.pins).toHaveLength(500);
    expect(town.strokes).toHaveLength(10);
    expect(town.names!.a).toHaveLength(200);
  });

  it.each([
    ["an empty ring and hollow landmarks", { id: "l", ring: [], landmarks: [{}] }],
    ["a landmark with nothing in it", { landmarks: [{}] }],
    ["a street with no history", { roads: [{ id: "r" }] }],
    ["a name that is not a list", { names: { a: 1 } }],
  ])("drops a lock with %s (bug: the generator throws and the screen is stuck)", (_name, broken) => {
    const whole = { id: "l", ring: [[0, 0], [1, 0], [1, 1]], roads: [], lots: [], buildings: [], landmarks: [], squares: [], trees: [], walls: [], names: {} };
    expect(townOf({ locks: [whole] }).locks).toHaveLength(1);
    expect(townOf({ locks: [{ ...whole, ...broken }] }).locks).toEqual([]);
  });

  it("keeps every lock the generator itself captures (bug: a check too strict loses the DM's frozen blocks)", () => {
    const model = generateTown({ ...base.town, population: 2800, fortification: 1 });
    // A sample, as capturing is slow: a few plain blocks, and some a wall or a landmark reaches, of which there are few.
    const walled = model.blocks.filter((block) => wallsIn(model.walls, block.ring).length > 0).slice(0, 3);
    const marked = model.blocks.filter((block) => model.landmarks.some((mark) => pointInRing(block.ring, ...mark.at))).slice(0, 3);
    const locks = [...model.blocks.slice(0, 6), ...walled, ...marked].map((block) => lockBlock(model, block.id));
    expect(locks.length).toBeGreaterThan(5);
    const stored = JSON.parse(JSON.stringify(locks)) as unknown;
    expect(townOf({ locks: stored }).locks).toHaveLength(locks.length);
    // A check run over empty lists would pass whatever it asked of their items.
    for (const list of ["roads", "lots", "buildings", "landmarks", "walls"] as const) expect(locks.some((lock) => lock[list].length > 0)).toBe(true);
    // A grown town takes several seconds to generate.
  }, 60_000);

  it("imports a recipe the column accepts, or none at all (bug: one bad recipe fails the whole batch of places)", () => {
    // The column wants hand and paint as strings, so what is inserted is the parsed reading, not the raw value.
    expect(importableRecipe({ maker: "town", town: { seed: 1 } }, () => null)).toMatchObject({ hand: "surveyor", paint: "watercolour" });
    expect(importableRecipe({ maker: "castle", town: {} }, () => null)).toBeNull();
    expect(importableRecipe("junk", () => null)).toBeNull();
    const paths = Array.from({ length: 60 }, () => Array.from({ length: 300 }, () => [-1234.5678901, -1234.5678901]));
    const heavy = { id: "l", ring: [[0, 0], [1, 0], [1, 1]], roads: [], lots: [], buildings: [], landmarks: [], squares: [], trees: Array.from({ length: 60_000 }, () => -1234.5678901), walls: [{ ring: 0, kind: "stone", born: 0, runs: paths, gates: [], towers: [] }], names: {} };
    expect(importableRecipe(withTown({ locks: [heavy, { ...heavy, id: "m" }] }), () => null)).toBeNull();
  });
});
