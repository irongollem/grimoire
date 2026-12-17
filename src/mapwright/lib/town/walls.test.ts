import { describe, expect, it } from "vitest";
import { arterials } from "@/mapwright/lib/town/arterials";
import { datedOuterRing, generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { claimLandmarks } from "@/mapwright/lib/town/landmarks";
import { makeSettlement } from "@/mapwright/lib/town/settlement";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { MAX_BORN, tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type {
  Corridor,
  Frame,
  Ground,
  RawRoad,
  Settlement,
} from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import { contourWalls, gateWalls, outerRingRaw } from "@/mapwright/lib/town/walls";
import { NEVER, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const SEEDS = [1, 42, 1456, 31337];
const RIVER = { y: 0, halfWidth: 10 };

function wallsOn(
  ground: Ground,
  over: Partial<TownRecipe> = {},
  keepOut: { x: number; y: number; r: number }[] = [],
) {
  const recipe: TownRecipe = {
    seed: 1456,
    strokes: [],
    pins: [{ id: "m", kind: "market", x: 0, y: -95 }],
    population: 1000,
    order: null,
    sprawl: 0.5,
    fortification: 1,
    greenery: 0.5,
    locks: [],
    ...over,
  };
  const tuning = tune(recipe);
  const frame = makeFrame({ recipe, ground, tuning });
  const claims = claimLandmarks({ recipe, ground, frame });
  const land = { recipe, tuning, ground, frame, claims };
  const settlement = makeSettlement({ ...land, arterials: arterials(land).roads });
  return contourWalls({
    seed: recipe.seed,
    tuning,
    ground,
    frame,
    settlement,
    keepOut,
    pins: recipe.pins,
  });
}

describe("contourWalls", { timeout: 60_000 }, () => {
  it("draws the same line however fortified the town is, and only adds the outer ring", () => {
    // Bug: fortification moving a wall that was already standing.
    const low = wallsOn(testGround(), { fortification: 0.39 });
    const high = wallsOn(testGround(), { fortification: 0.41 });
    expect(low.map((c) => c.ring)).toEqual([0]);
    expect(high.map((c) => c.ring)).toEqual([0, 1, 2]);
    expect(high[0].runs).toEqual(low[0].runs);
    expect(high[0].born).toBeCloseTo(0.68 - 0.36 * 0.41, 9);
    expect(wallsOn(testGround(), { fortification: 0 })).toEqual([]);
  });

  it("earns a third ring from ordinary fortification, built last and inside the clock", () => {
    // Bug: a third ring only for a heavily fortified town, so a grown city at the default shows two; or one born past the clock.
    const some = wallsOn(testGround(), { fortification: 0.39 });
    const most = wallsOn(testGround(), { fortification: 0.41 });
    const more = wallsOn(testGround(), { fortification: 1 });
    expect(some.map((c) => c.ring)).toEqual([0]);
    expect(most.map((c) => c.ring)).toEqual([0, 1, 2]);
    expect(most[2].born).toBeGreaterThan(most[1].born);
    expect(more[2].born).toBeGreaterThan(more[1].born);
    for (const f of [0.4, 0.5, 1]) {
      for (const c of wallsOn(testGround(), { fortification: f })) expect(c.born).toBeLessThanOrEqual(1.3);
    }
    // The two inner rings stay where they were whatever the fortification.
    expect(most[1].runs).toEqual(more[1].runs);
    // The outer ring goes up round what has grown by the time it is built: built earlier, it is smaller.
    // Bug: a fixed outer edge, round empty ground in a city that walls early.
    const mean = (c: (typeof most)[number]) => c.runs.flat().reduce((sum, [x, y]) => sum + Math.hypot(x, y), 0) / c.runs.flat().length;
    expect(more[2].born).toBeLessThan(most[2].born);
    expect(mean(more[2])).toBeLessThan(mean(most[2]));
  });

  it("closes a ring that nothing interrupts", () => {
    // Bug: a gap where the last ray meets the first.
    for (const { runs } of wallsOn(testGround())) {
      expect(runs).toHaveLength(1);
      expect(runs[0][runs[0].length - 1]).toEqual(runs[0][0]);
    }
  });

  it("stays on the town's bank and 5 m out of the water", () => {
    // Bug: a wall marching across the river, or jittered into it.
    const ground = testGround({ river: RIVER });
    for (const seed of SEEDS) {
      const corridors = wallsOn(ground, { seed });
      const points = corridors.flatMap((c) => c.runs.flat());
      expect(points.length).toBeGreaterThan(20);
      // Only the end of a run, carried on to the bank, may stand closer than 5 m.
      const inland = corridors.flatMap((c) =>
        c.runs.flatMap((run) => run.slice(1, -1)),
      );
      expect(inland.filter(([, y]) => y > -15)).toEqual([]);
    }
  });

  /** A town whose edge is a true circle, so the water can be laid right along the wall. */
  function roundWall(dry: (metres: number) => boolean): Point[] {
    const ground: Ground = {
      ...testGround(),
      waterGap: (x, y) => (dry(Math.hypot(x, y)) ? 100 : 0),
    };
    const frame: Frame = {
      centre: [0, 0],
      crossing: null,
      tan: [1, 0],
      nrm: [0, -1],
      side: 1,
      sBase: (x, y) => Math.hypot(x, y) / 500,
      sAt: (x, y) => Math.hypot(x, y) / 500,
    };
    const tuning = {
      order: null,
      spread: 1,
      gapScale: 1,
      wallBorn: [0.4, null, null] as [number, null, null],
      greenery: 0.5,
    };
    // Only the outer ring asks the settlement anything.
    const settlement: Settlement = {
      canBuild: () => true,
      raw: () => 0,
      quarter: () => ({ grain: 1, plot: 1, gap: 1, open: 0, bend: 1 }),
      open: () => null,
      nuclei: [],
      openPlaces: [],
      dwellingsBy: () => 0,
    };
    return contourWalls({ seed: 1456, tuning, ground, frame, settlement })[0].runs.flat();
  }

  it("does not let the jitter push a vertex into water", () => {
    // Bug: points checked before the jitter only.
    const radius = Math.hypot(...roundWall(() => true)[0]);
    const points = roundWall((metres) => metres <= radius + 0.5);
    expect(points.length).toBeGreaterThan(20);
    expect(points.filter((p) => Math.hypot(...p) > radius + 0.5)).toEqual([]);
  });

  it("drops a resampled point that falls in water between two dry ones", () => {
    // Bug: a chord between two rays cutting across an inlet. Chords dip 0.1 m inside the circle.
    const radius = Math.hypot(...roundWall(() => true)[0]);
    const points = roundWall((metres) => metres >= radius - 0.03);
    expect(points.length).toBeGreaterThan(2);
    expect(points.filter((p) => Math.hypot(...p) < radius - 0.03)).toEqual([]);
  });

  it("keeps a run over the first ray in one piece", () => {
    // Bug: a wall open to the west cut in two again due east.
    const ground: Ground = {
      ...testGround(),
      waterGap: (x) => (x < 0 ? 0 : 100),
    };
    expect(wallsOn(ground)[0].runs).toHaveLength(1);
  });

  it("drops a stub of wall", () => {
    // Bug: a three point wall left standing on a spit of dry ground.
    const ground: Ground = {
      ...testGround(),
      waterGap: (x, y) => (x > 0 && Math.abs(y + 95) < 0.1 * x ? 100 : 0),
    };
    expect(wallsOn(ground).flatMap((c) => c.runs)).toEqual([]);
  });

  it("keeps out of ground the brush cleared", () => {
    // Bug: a wall marching through a patch the DM painted "nothing here".
    const [x, y] = wallsOn(testGround())[0].runs[0][5];
    const patch = { x, y, r: 80 };
    const ground: Ground = { ...testGround(), clear: (x, y) => (Math.hypot(x - patch.x, y - patch.y) < patch.r ? 1 : 0) };
    const points = wallsOn(ground).flatMap((c) => c.runs.flat());
    expect(points.length).toBeGreaterThan(20);
    expect(points.filter(([x, y]) => Math.hypot(x - patch.x, y - patch.y) < patch.r)).toEqual([]);
  });

  it("stops at the edge of the sheet", () => {
    // Bug: walls drawn off the map.
    const ground: Ground = {
      ...testGround(),
      bounds: { x0: -100, y0: -200, x1: 100, y1: 0 },
    };
    const points = wallsOn(ground).flatMap((c) => c.runs.flat());
    expect(
      points.filter(([x, y]) => Math.abs(x) > 108 || y < -208 || y > 8),
    ).toEqual([]);
  });
});

describe("the outer ring", { timeout: 60_000 }, () => {
  /** A town that is built exactly where `built` says, round (0, 0), and holds however many it is asked for. */
  function outerOn(
    built: (metres: number, angle: number, x: number, y: number) => boolean,
    {
      ground = testGround(),
      middle = null,
      keepOut = [],
    }: { ground?: Ground; middle?: number | null; keepOut?: { x: number; y: number; r: number }[] } = {},
  ) {
    const frame: Frame = {
      centre: [0, 0],
      crossing: null,
      tan: [1, 0],
      nrm: [0, -1],
      side: 1,
      sBase: (x, y) => Math.hypot(x, y) / 500,
      sAt: (x, y) => Math.hypot(x, y) / 500,
    };
    const settlement: Settlement = {
      canBuild: (x, y) => keepOut.every((d) => Math.hypot(x - d.x, y - d.y) >= d.r),
      raw: (x, y) => (built(Math.hypot(x, y), Math.atan2(y, x), x, y) ? 0 : 9),
      quarter: () => ({ grain: 1, plot: 1, gap: 1, open: 0, bend: 1 }),
      open: () => null,
      nuclei: [],
      openPlaces: [],
      dwellingsBy: (raw) => raw * 10_000,
    };
    const tuning = { order: null, spread: 1, gapScale: 1, wallBorn: [null, middle, 1.1] as [null, number | null, number], greenery: 0.5 };
    const rings = contourWalls({ seed: 1456, tuning, ground, frame, settlement, keepOut });
    const points = rings.find((c) => c.ring === 2)?.runs.flat() ?? [];
    /** Metres out to the wall's vertices within 4 degrees of an angle. */
    const at = (degrees: number) =>
      points
        .filter(([x, y]) => Math.abs(Math.atan2(y, x) - (degrees * Math.PI) / 180) < 0.07)
        .map((p) => Math.hypot(...p));
    return { rings, points, at };
  }
  const east = (angle: number, half = 0.2) => Math.abs(angle) < half;

  it("follows the built ground, a little outside it", () => {
    // Bug: a ring at a radius, whatever stands inside it.
    const { points } = outerOn((r, a) => r <= (east(a, 1.2) ? 900 : 600));
    const near = points.filter(([x, y]) => Math.abs(Math.atan2(y, x)) < 0.6).map((p) => Math.hypot(...p));
    const away = points.filter(([x]) => x < -100).map((p) => Math.hypot(...p));
    expect(Math.min(...near)).toBeGreaterThan(890);
    expect(Math.max(...near)).toBeLessThan(960);
    expect(Math.min(...away)).toBeGreaterThan(590);
    expect(Math.max(...away)).toBeLessThan(660);
  });

  it("crosses a short gap in the houses and stops at a long one", () => {
    // Bug: a wall stopping at every paddock, or running out round a hamlet across an open field.
    const short = outerOn((r) => r <= 600 || (r >= 660 && r <= 800));
    expect(Math.min(...short.at(0))).toBeGreaterThan(780);
    // The far houses are joined to the town by one lane, so only the empty stretch stops the wall.
    const long = outerOn((r, a) => r <= 600 || (r >= 720 && r <= 900) || (r <= 720 && Math.abs(a - Math.PI / 2) < 0.1));
    expect(Math.max(...long.at(0))).toBeLessThan(660);
  });

  it("does not run out along a single finger of houses", () => {
    // Bug: one ribbon drawing a spike of wall with empty ground on both its sides.
    const { points } = outerOn((r, a) => r <= 600 || (r <= 1200 && east(a, 0.02)));
    expect(Math.max(...points.map((p) => Math.hypot(...p)))).toBeLessThan(760);
  });

  it("never comes inside the ring before it", () => {
    // Bug: the outer wall crossing the middle one where the town has not built past it.
    const { rings, points } = outerOn((r) => r <= 200, { middle: 0.8 });
    const middle = Math.max(...(rings.find((c) => c.ring === 1)?.runs.flat() ?? []).map((p) => Math.hypot(...p)));
    expect(Math.min(...points.map((p) => Math.hypot(...p)))).toBeGreaterThan(middle);
  });

  it("runs on to a river instead of drawing in toward the centre", () => {
    // Bug: the rays the water cuts short pulling the wall beside them in, leaving built ground outside.
    const { rings } = outerOn((r) => r <= 800, { ground: testGround({ river: { y: 60, halfWidth: 10 } }) });
    const ends = rings.flatMap((c) => c.runs.flatMap((run) => [run[0], run[run.length - 1]]));
    expect(Math.min(...ends.map(([x]) => Math.abs(x)))).toBeGreaterThan(790);
  });

  it("counts a landmark's ground as part of the town", () => {
    // Bug: a castle inside the town ending the wall at its near side, as if it were open country.
    const { at } = outerOn((r) => r <= 600, { keepOut: [{ x: 300, y: 0, r: 100 }] });
    expect(Math.min(...at(0))).toBeGreaterThan(590);
  });

  it("goes round only what one piece with the centre has built", () => {
    // Bug: the rays picking up a detached patch beyond open ground. The patch is 60 m of nodes off: near enough
    // for a ray to step across, too far to be the same piece.
    const main = (x: number, y: number) => Math.abs(x) <= 300 && Math.abs(y) <= 300;
    const { at } = outerOn((_r, _a, x, y) => main(x, y) || (x >= 380 && x <= 600 && Math.abs(y) <= 300));
    expect(Math.max(...at(0))).toBeLessThan(400);
  });
});

describe("the date of the outer ring", () => {
  const holding = (most: number): Settlement => ({
    canBuild: () => true,
    raw: () => 0,
    quarter: () => ({ grain: 1, plot: 1, gap: 1, open: 0, bend: 1 }),
    open: () => null,
    nuclei: [],
    openPlaces: [],
    dwellingsBy: (raw) => Math.min(raw, 1) * most,
  });

  it("goes round the ground that holds the town of that moment, and never more than 85% of all of it", () => {
    // Bug: a ring drawn at the last raw time, round everything the land could ever take.
    // Born 0.38 is 1,000 souls, 151.5 households.
    expect(outerRingRaw(holding(1000), 0.38)).toBeCloseTo(1000 / 6.6 / 1000, 6);
    expect(outerRingRaw(holding(1000), 1.1)).toBeCloseTo(0.85, 6);
  });

  const wall: Corridor[] = [
    { ring: 1, born: 0.8, runs: [] },
    { ring: 2, born: 1.19, runs: [] },
  ];

  it("is when the clock says that ground is full", () => {
    // Bug: a ring raised on the slider's date, before or long after its ground is built.
    const dated = datedOuterRing(wall, holding(1000), 1.19, () => 1.05);
    expect(dated.map((w) => w.born)).toEqual([0.8, 1.05]);
  });

  it("stays on the slider's date when the clock's is too late to draw", () => {
    // Bug: a ring born at NEVER, or in the last moment of the clock, so no town ever shows it.
    for (const late of [NEVER, MAX_BORN - 0.02]) {
      expect(datedOuterRing(wall, holding(1000), 1.19, () => late)[1].born).toBe(1.19);
    }
  });
});

/** A square of side 2 * half round the origin, a vertex every 50 m, closed. */
function square(half: number): Point[] {
  const steps = Array.from(
    { length: (2 * half) / 50 },
    (_, i) => -half + 50 * i,
  );
  return [
    ...steps.map((v): Point => [v, -half]),
    ...steps.map((v): Point => [half, v]),
    ...steps.map((v): Point => [0 - v, half]),
    ...steps.map((v): Point => [-half, 0 - v]),
    [-half, -half],
  ];
}

const corridors: Corridor[] = [
  { ring: 0, born: 0.4, runs: [square(100)] },
  { ring: 1, born: 0.8, runs: [square(200)] },
];

function road(id: string, kind: RawRoad["kind"], points: Point[]): RawRoad {
  return { id, way: id, kind, points, raw: points.map(() => 0), stem: null };
}

const gatePin = (id: string, x: number, y: number) => ({
  id,
  kind: "gate",
  x,
  y,
});

describe("gateWalls", { timeout: 60_000 }, () => {
  it("opens a gate where an arterial or a street crosses, in every ring, and none for a bridge", () => {
    // Bug: roads other than the arterials piercing the wall, a bridge gated, or the gate left off a ring.
    const { walls } = gateWalls({
      corridors,
      roads: [
        road("a", "arterial", [
          [0, 20],
          [300, 20],
        ]),
        road("s", "spur", [
          [-20, 0],
          [-20, 300],
        ]),
        road("b", "bridge", [
          [0, -20],
          [0, -300],
        ]),
      ],
      pins: [],
    });
    expect(walls.map((w) => w.gates.map((g) => [g.at, g.road, g.pin]))).toEqual(
      [
        [
          [[-20, 100], "s", null],
          [[100, 20], "a", null],
        ],
        [
          [[-20, 200], "s", null],
          [[200, 20], "a", null],
        ],
      ],
    );
    expect(walls.map((w) => w.born)).toEqual([0.4, 0.8]);
    expect(Math.abs(walls[0].gates[1].angle)).toBeCloseTo(Math.PI / 2, 9);
  });

  it("makes one gate of a road through a corner of the wall", () => {
    // Bug: both segments that meet at the vertex counting their own gate.
    const [inner] = gateWalls({
      corridors,
      roads: [
        road("a", "arterial", [
          [0, 0],
          [150, 0],
        ]),
      ],
      pins: [],
    }).walls;
    expect(inner.gates).toHaveLength(1);
  });

  it("leaves no tower within 16 m of a gate, and no tower twice", () => {
    // Bug: a tower standing in the gateway, or a closed run's first vertex towered twice.
    const [inner] = gateWalls({
      corridors,
      roads: [
        road("a", "arterial", [
          [0, 15],
          [150, 15],
        ]),
      ],
      pins: [],
    }).walls;
    expect(inner.towers).not.toContainEqual([100, 0]);
    expect(inner.towers).toContainEqual([100, 50]);
    // 16 vertices round the square, one of them taken by the gate.
    expect(inner.towers).toHaveLength(15);
  });

  it("is a palisade below town size and stone from it", () => {
    // Bug: a village walling itself in stone, or a city in timber.
    const rings: Corridor[] = [
      { ring: 0, born: 0.3, runs: [square(100)] },
      { ring: 1, born: 0.5, runs: [square(200)] },
    ];
    expect(
      gateWalls({ corridors: rings, roads: [], pins: [] }).walls.map(
        (w) => w.kind,
      ),
    ).toEqual(["palisade", "stone"]);
  });

  it("notes a gate pin no ring was bent to", () => {
    // Bug: a pin that cannot be kept dropped without a word.
    const { notes } = gateWalls({
      corridors,
      roads: [],
      pins: [gatePin("g", 10, 10), { id: "m", kind: "market", x: 0, y: 0 }],
    });
    expect(notes).toEqual([{ kind: "gate-unmet", ref: "g" }]);
  });
});

/** The pin's own gate on whichever wall of the model has it. */
function gateAt(model: TownModel, id: string) {
  return model.walls.flatMap((w) => w.gates).find((g) => g.pin === id);
}

describe("a gate pin", { timeout: 60_000 }, () => {
  const base: TownRecipe = {
    seed: 1456,
    strokes: [],
    pins: [],
    population: 20000,
    order: null,
    sprawl: 0.5,
    fortification: 0.5,
    greenery: 0.5,
    locks: [],
  };

  it.each(SEEDS)(
    "has the gate at the pin and the wall through it, in the ring it is near (seed %i)",
    (seed) => {
      // Bug: the gate left on the wall a long way off the pin, or only the outermost ring honoured.
      const plain = townOnGround({ ...base, seed }, testGround());
      const ring = plain.walls[0];
      // A point 60 m outside the inner ring, which is far from the outer one.
      const [x, y] = ring.runs[0][Math.floor(ring.runs[0].length / 3)];
      const length = Math.sqrt(
        (x - plain.centre[0]) ** 2 + (y - plain.centre[1]) ** 2,
      );
      const pin = {
        id: "g1",
        kind: "gate" as const,
        x: x + ((x - plain.centre[0]) / length) * 60,
        y: y + ((y - plain.centre[1]) / length) * 60,
      };
      const model = townOnGround({ ...base, seed, pins: [pin] }, testGround());
      const gate = gateAt(model, "g1");
      expect(gate?.at).toEqual([pin.x, pin.y]);
      const holder = model.walls.find((w) =>
        w.gates.some((g) => g.pin === "g1"),
      );
      expect(holder?.ring).toBe(0);
      expect(holder?.runs.flat()).toContainEqual([pin.x, pin.y]);
      expect(model.notes.filter((n) => n.kind === "gate-unmet")).toEqual([]);
    },
  );

  it("is noted when it stands in water, off the sheet, or in a town with no wall", () => {
    // Bug: a constraint that cannot be kept vanishing silently.
    const river = testGround({ river: { y: 0, halfWidth: 10 } });
    const inWater = townOnGround(
      { ...base, pins: [{ id: "w", kind: "gate", x: 0, y: 0 }] },
      river,
    );
    expect(inWater.notes).toContainEqual({ kind: "gate-unmet", ref: "w" });
    const off = townOnGround(
      { ...base, pins: [{ id: "o", kind: "gate", x: 5000, y: 0 }] },
      testGround(),
    );
    expect(off.notes).toContainEqual({ kind: "gate-unmet", ref: "o" });
    const bare = townOnGround(
      {
        ...base,
        fortification: 0,
        pins: [{ id: "n", kind: "gate", x: 150, y: 0 }],
      },
      testGround(),
    );
    expect(bare.notes).toContainEqual({ kind: "gate-unmet", ref: "n" });
    expect(bare.walls).toEqual([]);
  });
});

describe("the walls of a whole town", { timeout: 60_000 }, () => {
  const MODEL_SEEDS = [1, 7, 31];
  const recipe = (seed: number): TownRecipe => ({
    seed,
    strokes: [],
    pins: [],
    population: 20000,
    order: null,
    sprawl: 0.5,
    fortification: 1,
    greenery: 0.5,
    locks: [],
  });
  const models = new Map<number, TownModel>();
  const modelOf = (seed: number) => {
    const known = models.get(seed);
    if (known) return known;
    const made = generateTown(recipe(seed));
    models.set(seed, made);
    return made;
  };

  it.each(MODEL_SEEDS)(
    "has a gate wherever a road but a bridge crosses a wall (seed %i)",
    (seed) => {
      // Bug: a spur or a street driving through a wall with no gate.
      const model = modelOf(seed);
      const bare: string[] = [];
      for (const wall of model.walls) {
        const segments = wall.runs.flatMap((run) =>
          run.slice(1).map((b, i): [Point, Point] => [run[i], b]),
        );
        for (const r of model.roads.filter((x) => x.kind !== "bridge")) {
          for (let i = 1; i < r.points.length; i++) {
            for (const [a, b] of segments) {
              const t = segmentHit(r.points[i - 1], r.points[i], a, b);
              if (t === null) continue;
              const at = [
                r.points[i - 1][0] + (r.points[i][0] - r.points[i - 1][0]) * t,
                r.points[i - 1][1] + (r.points[i][1] - r.points[i - 1][1]) * t,
              ];
              if (
                !wall.gates.some(
                  (g) => Math.hypot(g.at[0] - at[0], g.at[1] - at[1]) <= 12,
                )
              )
                bare.push(`${wall.id}:${r.id}`);
            }
          }
        }
      }
      expect(bare).toEqual([]);
    },
  );

  it.each(MODEL_SEEDS)(
    "runs round every landmark, never through one (seed %i)",
    (seed) => {
      // Bug: a wall cutting through a mill, a motte or a keep.
      const model = modelOf(seed);
      const inside: string[] = [];
      for (const wall of model.walls) {
        for (const run of wall.runs) {
          for (let i = 1; i < run.length; i++) {
            for (let k = 0; k <= 4; k++) {
              const p = [
                run[i - 1][0] + ((run[i][0] - run[i - 1][0]) * k) / 4,
                run[i - 1][1] + ((run[i][1] - run[i - 1][1]) * k) / 4,
              ];
              for (const mark of model.landmarks) {
                if (
                  Math.hypot(p[0] - mark.at[0], p[1] - mark.at[1]) < mark.radius
                )
                  inside.push(`${wall.id}:${mark.id}`);
              }
            }
          }
        }
      }
      expect(inside).toEqual([]);
    },
  );

  it.each(MODEL_SEEDS)(
    "ends a broken run at the water's edge (seed %i)",
    (seed) => {
      // Bug: a wall stopping 5 to 41 m short of the river or the sea.
      const model = modelOf(seed);
      const gaps: number[] = [];
      const wet = (x: number, y: number) =>
        Math.min(
          ...model.water.flatMap((w) =>
            w.banks.flatMap((bank) =>
              bank.map(([bx, by]) => Math.hypot(bx - x, by - y)),
            ),
          ),
        );
      for (const wall of model.walls) {
        for (const run of wall.runs) {
          if (
            run[0][0] === run[run.length - 1][0] &&
            run[0][1] === run[run.length - 1][1]
          )
            continue;
          for (const end of [run[0], run[run.length - 1]]) {
            const near = wet(end[0], end[1]);
            // A run that stops for a landmark on the bank is not stopping for the water.
            const byMark = model.landmarks.some(
              (m) =>
                Math.hypot(end[0] - m.at[0], end[1] - m.at[1]) < m.radius + 40,
            );
            if (near < 60 && !byMark) gaps.push(near);
          }
        }
      }
      // Bank points are a few metres apart, so the nearest one is within a couple of metres of the true edge.
      expect(gaps.filter((g) => g > 12)).toEqual([]);
    },
  );
});
