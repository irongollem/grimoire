import { describe, expect, it, vi } from "vitest";
import { fallsAt, roadFade, roadFadeAt, stillLit, untouched } from "@/mapwright/lib/ink/decline";
import { houseState, houseWhere } from "@/mapwright/lib/ink/declineBuildings";
import * as harmModule from "@/mapwright/lib/ink/harm";
import { harmOf, hurtOf, type Harm } from "@/mapwright/lib/ink/harm";
import { block, ground, house, lake, middle, rect, scar, townWithHouses } from "@/mapwright/lib/ink/harmTestKit";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import { DEFAULT_MOOD, type Decline, type InkOptions } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";
import type { Scar } from "@/mapwright/public/types";

vi.mock("@/mapwright/lib/ink/harm", async (original) => {
  const real = await original<typeof import("@/mapwright/lib/ink/harm")>();
  return { ...real, harmOf: vi.fn(real.harmOf) };
});

const STEPS: Decline[] = ["waning", "ruined", "abandoned"];
const SHARES = { waning: 0.2, ruined: 0.62, abandoned: 0.92 } as Record<Decline, number>;

const burnedOf = (town: TownModel, harm: Harm) => town.buildings.filter((b) => harm.burn(...middle(b)) >= 0.5);
const wetOf = (town: TownModel, harm: Harm) => town.buildings.filter((b) => harm.depth(...middle(b)) > 0.1);
const idsOf = (list: { id: string }[]) => new Set(list.map((b) => b.id));

const OPTIONS: InkOptions = {
  hand: "quill",
  paint: "watercolour",
  mood: { ...DEFAULT_MOOD, light: "night" },
  culture: "human",
  decline: "none",
  units: "metres",
  labels: false,
  furniture: false,
  pins: [],
  title: {},
};
const scene = (model: TownModel, options: Partial<InkOptions>, view = TEST_VIEW) =>
  buildScene({ model, t: 1, view, size: { width: 1600, height: 1131 }, seed: TEST_SEED, options: { ...OPTIONS, ...options }, measure: fakeMeasurer });

describe("when there is a harm at all", () => {
  const town = townWithHouses(block(-100, -100, 100, 100));

  it("is nothing for no cause, frost, a decline of none, or an empty scar list", () => {
    // Bug: a harm built for frost or for nothing, so every layer left the plain drawing.
    for (const ask of [{ decline: "ruined" }, { decline: "ruined", cause: "frost" }, { decline: "none", cause: "fire" }, { decline: "none", scars: [] }] as const) {
      expect(harmOf(town, 1, ask)).toBeUndefined();
    }
    expect(untouched({ decline: "none" })).toBe(true);
  });

  it("is there for a painted scar on a town that has not declined", () => {
    // Bug: scars gated on the decline.
    const harm = harmOf(town, 1, { decline: "none", scars: [scar("burned", [[0, 0]], 60)] })!;
    expect(harm.fire).toBe(true);
    expect(untouched({ decline: "none", harm })).toBe(false);
    expect(harm.burn(0, 0)).toBeGreaterThanOrEqual(0.5);
  });

  it("keeps one answer for a copy of the model, and another for a second town on the same ground", () => {
    // Bug: keyed by the height lattice, which two towns grown on one ground share, so the second burned like the first.
    const height = ground();
    const west = townWithHouses(block(-300, -100, -100, 100), { height });
    const east = townWithHouses(block(100, -100, 300, 100), { height });
    const ask = { decline: "ruined", cause: "fire" } as const;
    const first = harmOf(west, 1, ask)!;
    expect(harmOf({ ...west, labels: [] }, 1, ask)).toBe(first);
    expect(burnedOf(east, harmOf(east, 1, ask)!).length).toBeGreaterThan(0.5 * east.buildings.length);
  });
});

describe("fire", () => {
  const town = townWithHouses(block(-200, -200, 200, 200));
  const at = (decline: Decline) => harmOf(town, 1, { decline, cause: "fire" })!;

  it.each(STEPS)("%s: burns the step's share of the houses", (decline) => {
    // Bug: the cutoff read off the times without the ragged edge, or off the nodes and not the houses.
    expect(burnedOf(town, at(decline))).toHaveLength(Math.round(SHARES[decline] * town.buildings.length));
  });

  it("burns at a later step all that it burned at an earlier one", () => {
    // Bug: a seat or an edge that moves with the step.
    const [waning, ruined, abandoned] = STEPS.map((s) => idsOf(burnedOf(town, at(s))));
    expect([...waning].every((id) => ruined.has(id))).toBe(true);
    expect([...ruined].every((id) => abandoned.has(id))).toBe(true);
  });

  it("does not cross a river while the near bank still has timber", () => {
    // Bug: water costing no more than open ground.
    const split = townWithHouses([...block(-44, -200, -12, 200, 16), ...block(12, -200, 44, 200, 16)], { water: [lake(rect(-6, -640, 6, 640))] });
    const sides = new Set(burnedOf(split, harmOf(split, 1, { decline: "waning", cause: "fire" })!).map((b) => Math.sign(middle(b)[0])));
    expect(sides.size).toBe(1);
  });

  it("is held by a river too narrow to show on the lattice", () => {
    // Bug: water read at the nodes only, so a stream between two columns of nodes let the fire through.
    const course = { points: [[8, -640], [8, 640]] as [number, number][], halfWidth: [3, 3] };
    const river = { id: "r", kind: "river", source: "seed", course, banks: [], area: [] } as TownModel["water"][number];
    const split = townWithHouses([...block(-36, -200, -4, 200, 16), ...block(20, -200, 52, 200, 16)], { water: [river] });
    const sides = new Set(burnedOf(split, harmOf(split, 1, { decline: "waning", cause: "fire" })!).map((b) => middle(b)[0] > 8));
    expect(sides.size).toBe(1);
  });

  it.each(["fire", "flood"] as const)("a painted %s only adds: nothing hurt or fallen before the dab is spared by it", (cause) => {
    // Bug: the painted burn taken as the fire's seat (one dab in empty fields un-burned hundreds of houses), or
    // the painted houses counted against the share, so houses elsewhere stood up again.
    const strip = townWithHouses(block(-400, -20, 400, 20), { water: cause === "flood" ? [lake(rect(-640, -640, -420, 640))] : [] });
    const gone = (scars?: Scar[]) => {
      const harm = harmOf(strip, 1, { decline: "waning", cause, scars })!;
      return {
        burned: idsOf(burnedOf(strip, harm)),
        wet: idsOf(wetOf(strip, harm)),
        lost: idsOf(strip.buildings.filter((b) => hurtOf(harm, b.id, middle(b)) || fallsAt("waning", { cause, harm }, b.id, 0, ...middle(b)))),
      };
    };
    const before = gone();
    const kind = cause === "fire" ? "burned" : "flooded";
    for (const scars of [[scar(kind, [[0, 600]], 40)], [scar(kind, [[390, 0]], 120)]]) {
      const after = gone(scars);
      for (const part of ["burned", "wet", "lost"] as const) for (const id of before[part]) expect(after[part].has(id), `${part} ${id}`).toBe(true);
    }
  });

  it("chars the town and not the country round it, but burns open ground where it was painted", () => {
    // Bug: the fire's field running on over open fields and woods, a grey sheet far from any house.
    const lost = at("abandoned");
    const inside = burnedOf(town, lost)[0];
    expect(lost.burn(...middle(inside))).toBeGreaterThanOrEqual(0.5);
    const [x, y] = middle(inside);
    expect(lost.burn(x, y + 600)).toBe(0);
    const edge = Math.max(...town.buildings.map((b) => middle(b)[0]));
    for (const b of town.buildings) if (middle(b)[0] === edge) expect(lost.burn(edge + 60, middle(b)[1])).toBe(0);
    const painted = harmOf(town, 1, { decline: "abandoned", cause: "fire", scars: [scar("burned", [[0, 600]], 40)] })!;
    expect(painted.burn(0, 600)).toBeGreaterThanOrEqual(0.5);
  });

  it("answers for the year asked, not for one it worked out before", () => {
    // Bug: `t` left out of either cache key, so a year looked back at burned as today does: the cutoff and ragged
    // edge of today's harm, or a fire spread through houses not yet built.
    const gap = 0.8;
    const grown = () =>
      townWithHouses([
        ...block(-300, -40, -200, 40, 20),
        ...block(-190, -40, 90, 40, 16).map((b) => ({ ...b, born: gap, parts: b.parts.map((p) => ({ ...p, born: gap })) })),
        ...block(100, -100, 200, 100, 16).map((b) => ({ ...b, born: gap, parts: b.parts.map((p) => ({ ...p, born: gap })) })),
        ...block(100, 140, 200, 200, 20),
      ]);
    const burnAt = (town: TownModel, t: number) => {
      const harm = harmOf(town, t, { decline: "ruined", cause: "fire" })!;
      return town.buildings.map((b) => harm.burn(...middle(b)));
    };
    const seen = grown();
    const today = burnAt(seen, 1);
    const then = burnAt(seen, 0.5);
    expect(then).toEqual(burnAt(grown(), 0.5));
    expect(then).not.toEqual(today);
  });

  it("is worked out from the whole model, not the part a sheet shows", () => {
    // Bug: the harm built from the culled town, so a pan changed which houses burned.
    const spy = vi.mocked(harmModule.harmOf);
    spy.mockClear();
    const wide = townWithHouses([...block(-200, -100, 200, 100), house(600, 600)]);
    scene(wide, { decline: "ruined", cause: "fire" }, { cx: -200, cy: -100, width: 100 });
    expect(spy.mock.calls[0][0]).toBe(wide);
  });
});

describe("what a painted burn does to a house", () => {
  const town = testTown();
  const all = [scar("burned", [[-60, 0], [60, 0]], 200)];
  const harm = harmOf(town, 1, { decline: "none", scars: all })!;
  const burned = town.buildings.filter((b) => hurtOf(harm, b.id, middle(b)) === "burned");

  it("makes a shell of it and puts its lights out, though the town has not declined", () => {
    // Bug: the intact return taken before the harm was asked.
    expect(burned.length).toBeGreaterThan(4);
    for (const b of burned) {
      const where = houseWhere({ harm }, b)!;
      expect(houseState("none", b.id, where)).toBe("shell");
      expect(stillLit("none", b.id, where)).toBe(false);
    }
  });

  it("reaches the drawing: no window glows in a town painted over", () => {
    // Bug: the scene not handing the scars to its layers.
    const glow = (ops: ReturnType<typeof scene>) => ops.layers.ink.filter((op) => op.t === "discs" && op.alpha === 0.95).reduce((n, op) => n + (op.t === "discs" ? op.xyr.length : 0), 0);
    // Without the temple and the streets, whose windows and lamps are not a house's.
    const bare = { ...town, landmarks: [], roads: [] };
    const lit = glow(scene(bare, {}));
    expect(lit).toBeGreaterThan(0);
    // One in some fourteen is spared by its id and only scorched: dark as well.
    expect(glow(scene(bare, { scars: all }))).toBe(0);
  });
});

describe("flood", () => {
  // A lake in the west and ground climbing eastward, 1 m in 50 m.
  const height = ground((x) => Math.max(0, (x + 320) / 50));
  const west = lake(rect(-640, -640, -320, 640));
  const town = townWithHouses(block(-300, -100, 300, 100), { water: [west], height });
  const at = (decline: Decline) => harmOf(town, 1, { decline, cause: "flood" })!;

  it("floods the low ground first", () => {
    // Bug: the level read from the far end of the order, or not rising with the step.
    const [waning, ruined, abandoned] = STEPS.map((s) => idsOf(wetOf(town, at(s))));
    expect(waning.size).toBeGreaterThan(0);
    expect(ruined.size).toBeGreaterThan(waning.size);
    expect([...waning].every((id) => ruined.has(id))).toBe(true);
    expect([...ruined].every((id) => abandoned.has(id))).toBe(true);
    const east = Math.max(...town.buildings.filter((b) => waning.has(b.id)).map((b) => middle(b)[0]));
    expect(town.buildings.filter((b) => middle(b)[0] < east - 40).every((b) => waning.has(b.id))).toBe(true);
  });

  it("never climbs past the step's height, however much of the town stands high", () => {
    // Bug: no cap, so the share was met by water running up the hill.
    const harm = at("abandoned");
    // 4.5 m above the bank is 225 m east of the shore; the ripple of the edge is under 10 m.
    expect(town.buildings.filter((b) => middle(b)[0] > -320 + 16 + 225 + 10).every((b) => harm.depth(...middle(b)) <= 0)).toBe(true);
    expect(wetOf(town, harm).length).toBeGreaterThan(0);
  });

  it("pools in the hollows of a town with no water, and never on a crest", () => {
    // Bug: no seeds without water (nothing floods), or every node a seed (the crest floods too).
    const bowl = townWithHouses(block(-200, -100, 200, 100), { height: ground((x, y) => 8 - Math.abs(Math.abs(x) - 100) / 10 + Math.abs(y) / 500) });
    const wet = wetOf(bowl, harmOf(bowl, 1, { decline: "ruined", cause: "flood" })!).map((b) => Math.abs(middle(b)[0]));
    // Hollows at the middle and past 200 m; crests at 100 m on both sides.
    expect(wet.length).toBeGreaterThan(0);
    expect(wet.every((x) => Math.abs(x - 100) > 30)).toBe(true);
  });

  it("is exactly the stroke where the DM painted it", () => {
    // Bug: the cause's ragged noise, or a soft edge, on a painted flood.
    const harm = harmOf(town, 1, { decline: "none", scars: [scar("flooded", [[0, 0], [100, 0]], 40)] })!;
    for (let x = -50; x <= 150; x += 3) {
      for (const y of [38, -38]) if (x >= 0 && x <= 100) expect(harm.depth(x, y)).toBeGreaterThan(0.1);
      for (const y of [42, -42]) expect(harm.depth(x, y)).toBe(0);
    }
    expect(harm.depth(50, 0)).toBeGreaterThanOrEqual(1);
    expect(harm.floodRings({ x0: -100, y0: -100, x1: 200, y1: 100 })).toHaveLength(1);
  });

  it("winds an island the other way, so the canvas leaves it dry", () => {
    // Bug: rings wound by chance, which the non-zero fill paints over.
    const loop: [number, number][] = [[-100, -100], [100, -100], [100, 100], [-100, 100], [-100, -100]];
    const harm = harmOf(town, 1, { decline: "none", scars: [scar("flooded", loop, 30)] })!;
    const turns = harm.floodRings({ x0: -200, y0: -200, x1: 200, y1: 200 }).map((ring) => {
      let area = 0;
      for (let i = 0; i + 1 < ring.length; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      return Math.sign(area);
    });
    expect(turns.sort()).toEqual([-1, 1]);
  });
});

describe("what the cause does not reach", () => {
  // Rises above the lake: 10% of houses at 0.5 m, 50% between 1.5 and 2.1 m, 40% high and dry.
  const bands = [
    ...block(-300, -90, -300, 90, 20).map((b) => ({ b, h: 0.5 })),
    ...Array.from({ length: 50 }, (_, i) => ({ b: house(-250 + (i % 10) * 16, -60 + Math.floor(i / 10) * 20), h: 1.5 })),
    ...Array.from({ length: 40 }, (_, i) => ({ b: house(100 + (i % 10) * 16, -60 + Math.floor(i / 10) * 20), h: 30 })),
  ];
  const height = ground((x) => (x <= -340 ? 0 : x <= -292 ? (x < -330 ? 0 : 0.5) : x < 40 ? 1.5 : 30));
  const town = townWithHouses(bands.map(({ b }) => b), { height, water: [lake(rect(-640, -640, -340, 640))] });
  const gone = (decline: Decline) => {
    const harm = harmOf(town, 1, { decline, cause: "flood" })!;
    const hurt = idsOf(town.buildings.filter((b) => hurtOf(harm, b.id, middle(b))));
    const dry = town.buildings.filter((b) => !hurt.has(b.id) && fallsAt(decline, { cause: "flood", harm }, b.id, 0, ...middle(b)));
    return { harm, hurt, dry: idsOf(dry) };
  };

  it("falls as the plain decline does, so about the step's share is hurt or fallen", () => {
    // Bug: the plain share laid on the whole town on top of the flood, or none of the leftover at all.
    for (const decline of STEPS) {
      const { hurt, dry } = gone(decline);
      expect(Math.abs((hurt.size + dry.size) / town.buildings.length - SHARES[decline])).toBeLessThan(0.08);
    }
  });

  it("does not stand a fallen house up again at the next step", () => {
    // Bug: the leftover taken from this step alone, which shrinks when the water takes more of the step.
    const waning = gone("waning");
    const ruined = gone("ruined");
    expect(waning.dry.size).toBeGreaterThan(0);
    expect([...waning.dry].every((id) => ruined.dry.has(id) || ruined.hurt.has(id))).toBe(true);
  });

  it("lets nobody back into a house when a flood is painted on the high ground", () => {
    // Bug: painted houses counted against the step's share, so the leftover shrank and fallen houses stood again.
    for (const decline of STEPS) {
      const before = gone(decline);
      const scars = [scar("flooded", [[110, -40], [250, -40]], 30)];
      const harm = harmOf(town, 1, { decline, cause: "flood", scars })!;
      for (const b of town.buildings) {
        if (!before.dry.has(b.id) && !before.hurt.has(b.id)) continue;
        expect(hurtOf(harm, b.id, middle(b)) !== undefined || fallsAt(decline, { cause: "flood", harm }, b.id, 0, ...middle(b)), b.id).toBe(true);
      }
    }
  });

  it("leaves a road's fade as the plain decline has it", () => {
    // Bug: fire and flood weighted by reach from the heart, as frost is.
    const core = { x: 0, y: 0, r: 100, mean: 0.5 };
    for (const cause of ["fire", "flood"] as const) expect(roadFadeAt("ruined", { cause, core }, 0, 90, 0)).toBe(roadFade("ruined", 0));
  });
});
