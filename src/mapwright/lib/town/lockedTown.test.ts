/*
 * Locked blocks through the whole generator (#1456): a lock just taken changes nothing, and a lock holds its
 * content under another seed and other sliders without breaking the model round it.
 */
import { describe, expect, it } from "vitest";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock, namesIn, wallsIn } from "@/mapwright/lib/town/locks";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { testGround } from "@/mapwright/lib/town/testGround";
import { townAt } from "@/mapwright/lib/town/view";
import { NEVER, type Block, type TownLock, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...over,
});

const flat = testGround({ river: { y: 60, halfWidth: 12 } });
const onFlat = (over: Partial<TownRecipe> = {}) => townOnGround(recipe(over), flat);

const held = (ring: Point[], model: TownModel) =>
  model.buildings.filter((b) => pointInRing(ring, ...ringCentroid(b.parts[0].ring)));

function middle(model: TownModel, ring: Point[]): number {
  const [x, y] = ringCentroid(ring);
  return Math.sqrt((x - model.centre[0]) * (x - model.centre[0]) + (y - model.centre[1]) * (y - model.centre[1]));
}

/** Lasting blocks of the town itself with houses on them, nearest the centre first. */
function blocksOf(model: TownModel): Block[] {
  return model.blocks
    .filter((b) => b.gone >= NEVER && held(b.ring, model).length >= 3)
    .sort((a, b) => middle(model, a.ring) - middle(model, b.ring));
}

/** Two lasting blocks that share a stretch of road. */
function neighbours(model: TownModel): [Block, Block] {
  const blocks = blocksOf(model);
  const edges = (b: Block) =>
    new Set(b.ring.map((p, i) => [p.join(), b.ring[(i + 1) % b.ring.length].join()].sort().join(" ")));
  for (const one of blocks) {
    const own = edges(one);
    const two = blocks.find((b) => b !== one && [...edges(b)].some((edge) => own.has(edge)));
    if (two) return [one, two];
  }
  throw new Error("no two neighbouring blocks");
}

/** The model as it should read once locked: the same, with the blocks inside the rings marked. */
const marked = (model: TownModel, locks: TownLock[]): TownModel => ({
  ...model,
  blocks: model.blocks.map((b) => ({
    ...b,
    locked: locks.some((lock) => pointInRing(lock.ring, ...ringCentroid(b.ring))),
  })),
});

/** What must be true of any model, locked or not. */
function broken(model: TownModel): string[] {
  const bad: string[] = [];
  const ids = model.roads.map((r) => r.id);
  if (new Set(ids).size !== ids.length) bad.push("two roads of one id");
  if (ids.some((id) => id.includes("@lock@lock"))) bad.push("a lock of a lock");
  const roads = new Set(ids);
  for (const lot of model.lots) if (!roads.has(lot.road)) bad.push(`lot ${lot.id} on no road ${lot.road}`);
  for (const bridge of model.bridges) if (!roads.has(bridge.road)) bad.push(`bridge ${bridge.id} on no road`);
  for (const gate of model.walls.flatMap((w) => w.gates)) if (!roads.has(gate.road)) bad.push("gate on no road");
  const lots = new Set(model.lots.map((l) => l.id));
  if (lots.size !== model.lots.length) bad.push("two lots of one id");
  for (const b of model.buildings) if (!lots.has(b.lot)) bad.push(`house ${b.id} on no lot`);
  const segments = model.roads.flatMap((road) =>
    road.id.includes("@lock") ? road.points.slice(1).map((p, i) => [road.points[i].join(), p.join()].sort().join(" ")) : [],
  );
  if (new Set(segments).size !== segments.length) bad.push("a locked segment twice");
  return bad;
}

function holds(lock: TownLock, model: TownModel): void {
  const houses = new Map(model.buildings.map((b) => [b.id, b]));
  const lots = new Map(model.lots.map((l) => [l.id, l]));
  for (const house of lock.buildings) expect(houses.get(house.id)).toEqual(house);
  for (const lot of lock.lots) {
    const now = lots.get(lot.id);
    expect({ ...now, road: "", ward: "" }).toEqual({ ...lot, road: "", ward: "" });
  }
  expect(held(lock.ring, model).map((b) => b.id).filter((id) => !lock.buildings.some((b) => b.id === id))).toEqual([]);
  for (const mark of lock.landmarks) expect(model.landmarks).toContainEqual(mark);
  for (const place of lock.squares) expect(model.squares).toContainEqual(place);
  const off = lock.roads.flatMap((road) =>
    road.points.filter(([x, y]) => !model.roads.some((r) => nearestOnPolyline(r.points, x, y).distance < 0.01)),
  );
  expect(off).toEqual([]);
  // Nothing the town grew runs through the block: every segment inside is one the lock holds.
  const mine = new Set(lock.roads.flatMap((r) => r.points.slice(1).map((p, i) => [r.points[i].join(), p.join()].sort().join(" "))));
  const strangers = model.roads.flatMap((road) =>
    road.points.slice(1).flatMap((p, i) => {
      const a = road.points[i];
      const [x, y] = [(a[0] + p[0]) / 2, (a[1] + p[1]) / 2];
      const own = mine.has([a.join(), p.join()].sort().join(" "));
      return !own && pointInRing(lock.ring, x, y) && nearestOnPolyline([...lock.ring, lock.ring[0]], x, y).distance > 1 ? [road.id] : [];
    }),
  );
  expect(strangers).toEqual([]);
  expect(model.dwellingBorn).toEqual(model.buildings.map((b) => b.born).sort((a, b) => a - b));
  expect(broken(model)).toEqual([]);
}

const sorted = <T>(items: T[]) => items.map((i) => JSON.stringify(i)).sort();

/** Trees (six numbers each) whose centre is in the ring, as one string a tree. */
function treesIn(trees: readonly number[], ring: Point[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < trees.length; i += 6) {
    if (pointInRing(ring, trees[i], trees[i + 1])) out.push(trees.slice(i, i + 6).join());
  }
  return out.sort();
}

/** Everything a lock holds, text and wall pieces and trees included, as the model has it now. */
function holdsAll(lock: TownLock, model: TownModel): void {
  holds(lock, model);
  expect(namesIn(model, lock.ring)).toEqual(lock.names);
  // A gate's road is renamed when the road it stood on was cut, so only the road is left out.
  const bare = (walls: TownLock["walls"]) => walls.map((w) => ({ ...w, gates: w.gates.map((g) => ({ ...g, road: "" })) }));
  expect(sorted(bare(wallsIn(model.walls, lock.ring)))).toEqual(sorted(bare(lock.walls)));
  expect(treesIn(model.outskirts.trees, lock.ring)).toEqual(treesIn(lock.trees, lock.ring));
}

/** A town whose temple stands in a block a wall runs through, which not every seed's does. */
const NAMED = 5;

/** A block with a temple and a wall in it, and one with a wall and named streets, that are not the same. */
function namedBlocks(model: TownModel): [Block, Block] {
  const lasting = model.blocks.filter((b) => b.gone >= NEVER);
  const temple = lasting.find(
    (b) => wallsIn(model.walls, b.ring).length > 0 && model.landmarks.some((l) => l.kind === "temple" && pointInRing(b.ring, ...l.at)),
  );
  const street = lasting.find(
    (b) =>
      b !== temple &&
      wallsIn(model.walls, b.ring).length > 0 &&
      Object.keys(namesIn(model, b.ring)).some((id) => id.startsWith("street:st")),
  );
  if (!temple || !street) throw new Error("no block with a temple and a wall, or none with a wall and a street name");
  return [temple, street];
}

describe("a lock just taken", { timeout: 120_000 }, () => {
  it.each([7, 11, 23])("changes nothing but the block's mark, one block or two neighbours (seed %i)", (seed) => {
    // Bug: a lock that reshuffles the town round it, or doubles the road two neighbours share.
    const model = onFlat({ seed });
    const blocks = blocksOf(model);
    const sets = [[blocks[0]], [blocks[blocks.length >> 1]], neighbours(model)];
    for (const set of sets) {
      const locks = set.map((b) => lockBlock(model, b.id));
      const again = onFlat({ seed, locks });
      expect(set.every((b) => again.blocks.find((x) => x.id === b.id)?.locked)).toBe(true);
      expect(again).toEqual(marked(model, locks));
    }
  });

  it("changes nothing, labels and wall pieces included, round a temple, a wall and named streets", () => {
    // Bug: a lock whose names or wall pieces differ from the generated ones even when nothing was changed.
    const model = onFlat({ seed: NAMED });
    const locks = namedBlocks(model).map((b) => lockBlock(model, b.id));
    expect(locks[0].walls.length).toBeGreaterThan(0);
    expect(Object.keys(locks[0].names).some((id) => id.startsWith("landmark:temple"))).toBe(true);
    expect(onFlat({ seed: NAMED, locks })).toEqual(marked(model, locks));
  });

  it("changes nothing round the landmarks and the square, on the town's own land", () => {
    // Bug: a locked landmark claimed twice, redated, or clearing the ground its neighbours already kept.
    const model = generateTown(recipe());
    const inside = (b: Block) => model.landmarks.filter((l) => pointInRing(b.ring, ...l.at)).length;
    const block = model.blocks.filter((b) => b.gone >= NEVER && inside(b) > 0).sort((a, b) => inside(b) - inside(a))[0];
    const lock = lockBlock(model, block.id);
    expect(lock.landmarks.length).toBeGreaterThan(0);
    expect(generateTown(recipe({ locks: [lock] }))).toEqual(marked(model, [lock]));
  });
});

describe("a lock under another recipe", { timeout: 120_000 }, () => {
  const source = onFlat();
  const pair = neighbours(source).map((b) => lockBlock(source, b.id));
  const other: Partial<TownRecipe> = { seed: 11, sprawl: 0.8, fortification: 0.2, order: 0.9 };

  it.each([
    ["another seed and sliders", other],
    ["a third seed, no walls to speak of", { seed: 23, sprawl: 0.2, fortification: 0.9, order: 0.1 }],
  ])("holds a temple, a wall and named streets entire, names, wall pieces and trees too (%s)", (_name, change) => {
    // Bug: a locked dedication or street name that follows the seed, or a wall that goes through the block unlocked.
    const named = onFlat({ seed: NAMED });
    const [one, two] = namedBlocks(named).map((b) => lockBlock(named, b.id));
    const locks = [one, two];
    expect(locks.every((lock) => lock.walls.length > 0 && Object.keys(lock.names).length > 0)).toBe(true);
    const model = onFlat({ ...change, locks });
    for (const lock of locks) holdsAll(lock, model);
    // The names are the ones the original had, not what the new seed would say.
    const temple = Object.entries(one.names).find(([id]) => id.startsWith("landmark:temple"));
    if (!temple) throw new Error("no temple name");
    expect(model.labels.find((l) => l.id === temple[0])?.texts).toEqual(temple[1]);
    expect(onFlat({ ...change, locks: [] }).labels.find((l) => l.id === temple[0])?.texts).not.toEqual(temple[1]);
    expect(model.labels.map((l) => l.id)).toEqual([...new Set(model.labels.map((l) => l.id))]);
  });

  it("lets a DM rename after locking: recipe names win over locked ones", () => {
    // Bug: a locked name that cannot be renamed again.
    const named = onFlat({ seed: NAMED });
    const lock = namedBlocks(named).map((b) => lockBlock(named, b.id))[0];
    const [id] = Object.keys(lock.names).filter((k) => k.startsWith("landmark:temple"));
    expect(onFlat({ locks: [lock], names: { [id]: "My Temple" } }).labels.find((l) => l.id === id)?.texts.every((t) => t.text === "My Temple")).toBe(true);
  });

  it("holds two neighbours exactly and leaves a sound model", () => {
    // Bug: a locked block regrown, built over, or a lot left naming a road that was cut away.
    const model = onFlat({ ...other, locks: pair });
    for (const lock of pair) holds(lock, model);
  });

  it("can be locked again without a second suffix", () => {
    // Bug: ids growing "@lock@lock", or a relock that loses the block.
    const first = onFlat({ ...other, locks: [pair[0]] });
    const block = first.blocks.find((b) => b.locked && b.gone >= NEVER && held(b.ring, first).length > 0);
    if (!block) throw new Error("no locked block");
    const again = lockBlock(first, block.id);
    holds(again, onFlat({ ...other, locks: [again] }));
  });

  it("holds a landmark and its date", () => {
    // Bug: a locked temple moved by the seed, or a second one beside it.
    const block = source.blocks.find(
      (b) => b.gone >= NEVER && source.landmarks.some((l) => l.kind === "temple" && pointInRing(b.ring, ...l.at)),
    );
    if (!block) throw new Error("no block with the temple");
    const lock = lockBlock(source, block.id);
    const model = onFlat({ ...other, locks: [lock] });
    holds(lock, model);
    expect(model.landmarks.filter((l) => l.kind === "temple").map((l) => l.id)).toEqual(
      lock.landmarks.filter((l) => l.kind === "temple").map((l) => l.id),
    );
  });

  it("joins a block the new town does not reach with a great road, up no earlier than its first house", () => {
    // Bug: a locked hamlet left as an island, a road to it older than the block, or one added where the block already has a road out.
    const lock = pair[0];
    const [cx, cy] = ringCentroid(lock.ring);
    // The same block, carried out into empty country north of the town.
    const at = ([x, y]: Point): Point => [x + 900 - cx, y - 900 - cy];
    const line = (points: Point[]) => points.map(at);
    const far: TownLock = {
      ...lock,
      ring: line(lock.ring),
      roads: lock.roads.map((r) => ({ ...r, points: line(r.points) })),
      lots: lock.lots.map((l) => ({
        ...l,
        ring: line(l.ring),
        frontage: [at(l.frontage[0]), at(l.frontage[1])],
        garden: l.garden && { ...l.garden, ring: line(l.garden.ring) },
      })),
      buildings: lock.buildings.map((b) => ({
        ...b,
        parts: b.parts.map((p) => ({ ...p, ring: line(p.ring), ridge: [at(p.ridge[0]), at(p.ridge[1])] })),
      })),
      landmarks: [],
      squares: [],
      trees: [],
    };
    const model = onFlat({ locks: [far] });
    const ways = model.roads.filter((r) => r.id.startsWith("art-lock"));
    expect(ways).toHaveLength(1);
    const born = Math.min(...far.buildings.map((b) => b.born));
    // Up a little before the first house, never a trail from the founding out to a field with nothing in it.
    expect(ways[0].since[0].every((t) => t >= born - 0.02 - 1e-9)).toBe(true);
    expect(ways[0].points.every(([x, y]) => flat.waterGap(x, y) >= 2)).toBe(true);
    expect(onFlat({ locks: [lock] }).roads.filter((r) => r.id.startsWith("lane"))).toEqual([]);
  });

  it("says so when a locked house now stands in water", () => {
    // Bug: a house under a new river with nothing to tell the DM.
    const lock = pair[0];
    const [, y] = ringCentroid(lock.buildings[0].parts[0].ring);
    const model = townOnGround(recipe({ locks: [lock] }), testGround({ river: { y, halfWidth: 20 } }));
    expect(model.notes).toContainEqual({ kind: "lock-in-water", ref: lock.id });
    expect(onFlat({ locks: [lock] }).notes.filter((n) => n.kind === "lock-in-water")).toEqual([]);
  });

  it("holds on the town's own land, river and all", () => {
    // Bug: roads, lots or gates left naming what the lock cut away, where the ground bends every road.
    const model = generateTown(recipe({ seed: 23, locks: pair }));
    for (const lock of pair) holds(lock, model);
  });
});

describe("a lock keeps the streets it was drawn with", { timeout: 300_000 }, () => {
  // Bug: served.ts dated a locked street from the way back to a great road and from the houses outside the
  // ring, so a lock carried under another land drew its streets late, early or never, and lost the street's name.
  const POPULATIONS = [90, 600, 2800, 20000];
  const key = (a: Point, b: Point) => [a.join(), b.join()].sort().join(" ");

  /** The segments drawn at a moment whose middle is inside the ring, not on its edge, which belongs to the town. */
  function drawnIn(model: TownModel, t: number, ring: Point[]): string[] {
    const out: string[] = [];
    for (const road of townAt(model, t).roads) {
      for (let i = 0; i + 1 < road.points.length; i++) {
        const [a, b] = [road.points[i], road.points[i + 1]];
        const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (pointInRing(ring, x, y) && nearestOnPolyline([...ring, ring[0]], x, y).distance > 1) out.push(key(a, b));
      }
    }
    return out.sort();
  }

  /** The street names shown at a moment, for the streets the lock names. */
  const streetsShown = (model: TownModel, t: number, ids: string[]) =>
    townAt(model, t)
      .labels.filter((l) => ids.includes(l.id))
      .map((l) => `${l.id}=${l.texts.map((x) => x.text).join("/")}`)
      .sort();

  const SEA = { sea: { bearing: 0, distance: 150 } };
  const FAR_SEA = { sea: { bearing: 2, distance: 400 } };
  // Each case was found failing by sweeping seeds, land and the blocks locked: the lock is the `at`th share of
  // the model's blocks, in the order the model lists them.
  it.each([
    ["seed 5, a sea to the west: a street that goes missing", 5, FAR_SEA, 0.95, "all"],
    ["seed 6, the sea at 150 m: a whole stretch missing at a city", 6, SEA, 0.33, "lasting"],
    ["seed 13, the sea at 150 m: a village's streets missing", 13, SEA, 0.33, "lasting"],
  ] as const)("draws a locked block's streets and street names as the source did (%s)", (_name, seed, land, at, which) => {
    const source = generateTown(recipe({ seed, population: 2800 }));
    const list = which === "all" ? source.blocks : source.blocks.filter((b) => b.gone >= NEVER);
    const lock = lockBlock(source, list[Math.floor(list.length * at)].id);
    const model = generateTown(recipe({ seed, population: 2800, land, locks: [lock] }));
    const streets = Object.keys(lock.names).filter((id) => id.startsWith("street:"));
    for (const souls of POPULATIONS) {
      const t = bornForPopulation(souls);
      expect({ souls, drawn: drawnIn(model, t, lock.ring) }).toEqual({ souls, drawn: drawnIn(source, t, lock.ring) });
      expect({ souls, names: streetsShown(model, t, streets) }).toEqual({ souls, names: streetsShown(source, t, streets) });
    }
  });
});
