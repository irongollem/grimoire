import { describe, expect, it } from "vitest";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { LANDMARK_RADIUS } from "@/mapwright/lib/town/landmarkPlans";
import { claimLandmarks } from "@/mapwright/lib/town/landmarks";
import { bornForPopulation, tune } from "@/mapwright/lib/town/params";
import { makeFrame } from "@/mapwright/lib/town/site";
import type { Claims, Ground } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import { cliffEdges } from "@/mapwright/lib/strokes";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { LandmarkKind, TownPinKind, TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

const SEEDS = [1, 7, 42, 99, 1456, 2024, 31337, 90001];
const RIVER = { y: 0, halfWidth: 10 };

function recipe(over: Partial<TownRecipe> = {}): TownRecipe {
  return {
    seed: 1456,
    strokes: [],
    pins: [],
    population: 1000,
    order: null,
    sprawl: 0.5,
    fortification: 0,
    greenery: 0.5,
    locks: [],
    ...over,
  };
}

function claimsOn(ground: Ground, over: Partial<TownRecipe> = {}) {
  const made = recipe(over);
  const frame = makeFrame({ recipe: made, ground, tuning: tune(made) });
  return { frame, ...claimLandmarks({ recipe: made, ground, frame }) };
}

const pin = (id: string, kind: TownPinKind, x: number, y: number) => ({ id, kind, x, y });
const apart = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const of = (claims: Claims, kind: LandmarkKind) => claims.landmarks.filter((l) => l.kind === kind);

function overlaps(claims: Claims) {
  return claims.reserves.flatMap((a, i) =>
    claims.reserves
      .slice(i + 1)
      .filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r)
      .map((b) => [a, b]),
  );
}

describe("pinned landmarks", () => {
  it("stand exactly at every pin of their kind, in place of the generated one", () => {
    // Bug: only the first pin of a kind honoured, a pin nudged to fit, or the seed's temple built as well.
    for (const seed of SEEDS) {
      const claims = claimsOn(testGround(), {
        seed,
        pins: [pin("a", "temple", 12.3, -45.6), pin("b", "temple", 14, -44)],
      });
      expect(of(claims, "temple").map((l) => [l.pin, l.at])).toEqual([
        ["a", [12.3, -45.6]],
        ["b", [14, -44]],
      ]);
    }
  });

  it("are kept in water, with a note", () => {
    // Bug: a wet pin dropped, moved, or kept silently.
    const claims = claimsOn(testGround({ river: RIVER }), { pins: [pin("wet", "keep", 200, 0)] });
    expect(of(claims, "keep").map((l) => l.at)).toEqual([[200, 0]]);
    expect(claims.notes).toEqual([{ kind: "pin-in-water", ref: "wet" }]);
  });

  it("keep generated landmarks off their ground", () => {
    // Bug: the seed building a temple or a keep on top of what the DM placed.
    const ground = testGround({ river: RIVER });
    for (const seed of SEEDS) {
      const free = claimsOn(ground, { seed });
      const pins = free.landmarks.map((l, i) => pin(`p${i}`, "place", l.at[0], l.at[1]));
      const taken = claimsOn(ground, { seed, pins });
      const placed = taken.reserves.slice(0, pins.length);
      for (const l of taken.landmarks) {
        for (const r of placed) expect(apart(l.at, [r.x, r.y])).toBeGreaterThanOrEqual(l.radius + 12);
      }
    }
  });

  it("move nothing that was not in the way", () => {
    // Bug: a draw from a running sequence, so one pin reshuffles the town.
    const ground = testGround({ river: RIVER });
    const free = claimsOn(ground);
    const pinned = claimsOn(ground, { pins: [pin("far", "place", 900, 900)] });
    expect(pinned.landmarks).toEqual(free.landmarks);
  });
});

const PINNABLE: LandmarkKind[] = ["temple", "keep", "hall", "guildhall", "mill", "docks", "well"];
const pinEach = PINNABLE.map((kind, i) => pin(`p-${kind}`, kind, -300 + 100 * i, -200));

/** What a landmark is made of, without its dates, which follow each town's own growth. */
const shapeOf = (town: ReturnType<typeof townOnGround>) =>
  town.landmarks
    .filter((l) => l.pin !== null)
    .map(({ stages, ...mark }) => ({
      ...mark,
      stages: stages.map((form) => ({ ...form, born: 0, parts: form.parts.map((part) => ({ ...part, born: 0 })) })),
    }));

/** The flat ground with discs brushed "nothing here". */
function brushed(at: readonly (readonly number[])[], r: number): Ground {
  const clear = (x: number, y: number) => (at.some((p) => Math.hypot(x - p[0], y - p[1]) < r) ? 1 : 0);
  return { ...testGround({ river: RIVER }), clear };
}

describe("a pinned landmark's content", () => {
  it("is the same whatever the seed and the sliders", () => {
    // Bug: a footprint turned by a draw from the seed, or by the seed's plaza, centre or river.
    const ground = testGround({ river: RIVER });
    const first = shapeOf(townOnGround(recipe({ seed: 1, pins: pinEach }), ground));
    expect(first.map((l) => l.kind)).toEqual(PINNABLE);
    for (const seed of [7, 1456]) {
      const over = { seed, pins: pinEach, sprawl: 1, fortification: 1, greenery: 0, order: 1 };
      expect(shapeOf(townOnGround(recipe(over), ground))).toEqual(first);
    }
    // The centre follows a market pin; nothing pinned may turn with it.
    const moved = [...pinEach, pin("m", "market", 150, -120)];
    expect(shapeOf(townOnGround(recipe({ seed: 1, pins: moved }), ground))).toEqual(first);
  }, 30_000);

  it("is shown from the founding, in its earliest form", () => {
    // Bug: a pinned keep that is invisible in a town of 90 souls.
    const town = townOnGround(recipe({ pins: pinEach }), testGround({ river: RIVER }));
    for (const mark of town.landmarks.filter((l) => l.pin !== null)) {
      expect(mark.stages[0].born, mark.kind).toBeLessThanOrEqual(bornForPopulation(90));
    }
    const keep = town.landmarks.find((l) => l.pin === "p-keep");
    expect(keep?.stages.map((s) => s.form)).toEqual(["motte", "keep"]);
    expect(keep?.stages[1].born).toBeGreaterThan(bornForPopulation(90));
  });

  it("turns a mill's water side to a river the DM drew beside it", () => {
    // Bug: the wheel of a mill on a brushed river turned inland.
    const river = { id: "s", kind: "river" as const, radius: 10, paths: [[[-500, 0], [500, 0]] as [number, number][]] };
    for (const y of [-20, 20]) {
      const claims = claimsOn(testGround({ river: RIVER }), { strokes: [river], pins: [pin("a", "mill", 90, y)] });
      const [mill] = of(claims, "mill");
      expect(Math.cos(mill.angle) * -Math.sign(y)).toBeCloseTo(1, 6);
    }
  });
});

describe("ground brushed empty", () => {
  it("leaves a pinned landmark out, with a note", () => {
    // Bug: a pin outranking the brush, so a keep stands where the DM painted nothing.
    // On the middle of the pin, then only on the rim: the footprint counts, not the point.
    for (const off of [() => 0, (kind: LandmarkKind) => LANDMARK_RADIUS[kind] + 2]) {
      const discs = pinEach.map((p, i) => [p.x, p.y - off(PINNABLE[i])]);
      const town = townOnGround(recipe({ pins: pinEach }), brushed(discs, 6));
      expect(town.landmarks).toEqual(town.landmarks.filter((l) => l.pin === null));
      expect(town.landmarks.map((l) => l.kind).filter((k) => PINNABLE.includes(k))).toEqual([]);
      for (const p of pinEach) expect(town.notes).toContainEqual({ kind: "pin-unreachable", ref: p.id });
    }
  }, 30_000);

  it("is claimed by no generated landmark", () => {
    // Bug: a candidate accepted without asking the brush.
    for (const seed of [1, 1456]) {
      const free = townOnGround(recipe({ seed }), testGround({ river: RIVER }));
      expect(free.landmarks.map((l) => l.kind).sort()).toEqual([...PINNABLE].sort());
      const discs = free.landmarks.map((l) => l.at);
      const town = townOnGround(recipe({ seed }), brushed(discs, 25));
      // Moved elsewhere, not merely dropped.
      expect(town.landmarks.length).toBeGreaterThanOrEqual(4);
      for (const l of town.landmarks) {
        for (const at of discs) expect(apart(l.at, at), `${seed} ${l.kind}`).toBeGreaterThanOrEqual(25 + l.radius - 1);
      }
    }
  }, 30_000);

  it("holds no keep when the whole ring is brushed, not even the fallback", () => {
    // Bug: the keep of last resort built without asking.
    const ground: Ground = { ...testGround(), clear: (x, y) => (Math.hypot(x, y) > 120 ? 1 : 0) };
    const town = townOnGround(recipe(), ground);
    expect(town.landmarks.filter((l) => l.kind === "keep")).toEqual([]);
  });

  it("gets no market square", () => {
    // Bug: a green and stalls inside a clear disc, including one that only bites a corner of the plaza.
    for (const at of [[0, -95], [27, -76]]) {
      const town = townOnGround(recipe({ pins: [pin("m", "market", 0, -95)] }), brushed([at], 4));
      // The market place's own square; the small greens farther out are on ground nobody brushed.
      expect(town.squares.filter((s) => s.id.startsWith("square")).flatMap((s) => s.stages)).toEqual([]);
      expect(town.notes).toContainEqual({ kind: "pin-unreachable", ref: "m" });
    }
  }, 30_000);
});

describe("generated landmarks", () => {
  it("do not move when fortification, sprawl or greenery do", () => {
    // Bug: a slider read by the stage that decides where the old town's buildings are.
    const ground = testGround({ river: RIVER });
    for (const seed of SEEDS) {
      const base = claimsOn(ground, { seed }).landmarks;
      expect(claimsOn(ground, { seed, fortification: 1 }).landmarks).toEqual(base);
      expect(claimsOn(ground, { seed, sprawl: 1 }).landmarks).toEqual(base);
      expect(claimsOn(ground, { seed, sprawl: 0, greenery: 1 }).landmarks).toEqual(base);
    }
  });

  it("never claim the same ground twice", () => {
    // Bug: a candidate taken without asking what is already there.
    for (const seed of SEEDS) {
      expect(overlaps(claimsOn(testGround(), { seed }))).toEqual([]);
      expect(overlaps(claimsOn(testGround({ river: RIVER }), { seed }))).toEqual([]);
    }
  });

  it("put the temple 78 m out, away from the river", () => {
    // Bug: the bearing taken from east, or toward the water.
    for (const seed of SEEDS) {
      const claims = claimsOn(testGround({ river: RIVER }), { seed });
      const [temple] = of(claims, "temple");
      const [cx, cy] = claims.frame.centre;
      expect(apart(temple.at, claims.frame.centre)).toBeCloseTo(78, 6);
      const toward = (temple.at[0] - cx) * claims.frame.nrm[0] + (temple.at[1] - cy) * claims.frame.nrm[1];
      expect(toward / 78).toBeGreaterThanOrEqual(Math.cos(0.6) - 1e-9);
    }
  });

  it("put the keep on the highest dry ground of the ring, well back from the water", () => {
    // Bug: the first candidate taken whatever its height, or a keep at the water's edge.
    for (const seed of SEEDS) {
      // Highest to the west, so the first candidate (due east) is the worst.
      const ground = testGround({ river: RIVER, heightAt: (x) => 0 - x });
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, -95)] });
      const [keep] = of(claims, "keep");
      expect(keep.at[0]).toBeLessThan(-150);
      expect(ground.waterGap(...keep.at)).toBeGreaterThanOrEqual(70);
      expect(apart(keep.at, of(claims, "temple")[0].at)).toBeGreaterThanOrEqual(110);
    }
  });

  it("keep the keep on the town's bank, however high the far one is", () => {
    // Bug: the keep cut off from its town by the river.
    for (const seed of SEEDS) {
      const ground = testGround({ river: RIVER, heightAt: (_x, y) => y });
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, -95)] });
      expect(ground.side(...of(claims, "keep")[0].at)).toBe(claims.frame.side);
    }
  });

  it("keep the keep 110 m from a temple pinned on the best ground", () => {
    // Bug: the two reserves merely touching, keep wall against church.
    for (const seed of SEEDS) {
      const ground = testGround({ heightAt: (x, y) => 0 - Math.hypot(x - 230, y) });
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, 0), pin("t", "temple", 230, 0)] });
      expect(apart(of(claims, "keep")[0].at, [230, 0])).toBeGreaterThanOrEqual(110);
    }
  });

  it("keep the keep 80 m inside the sheet", () => {
    // Bug: a motte hanging off the edge of the map.
    const ground: Ground = { ...testGround(), bounds: { x0: -300, y0: -300, x1: 300, y1: 300 } };
    for (const seed of SEEDS) {
      const [keep] = of(claimsOn(ground, { seed }), "keep");
      expect(Math.max(Math.abs(keep.at[0]), Math.abs(keep.at[1]))).toBeLessThanOrEqual(220);
    }
  });

  it("put the well on dry ground of the town's bank, off the market", () => {
    // Bug: a well across the river, in the mud of the bank, or in the middle of the stalls.
    const ground = testGround({ river: RIVER });
    for (let seed = 1; seed <= 60; seed++) {
      const claims = claimsOn(ground, { seed, pins: [pin("m", "market", 0, -25)] });
      for (const well of of(claims, "well")) {
        expect(ground.side(...well.at)).toBe(claims.frame.side);
        expect(ground.waterGap(...well.at)).toBeGreaterThanOrEqual(30);
        const [dx, dy] = [well.at[0], well.at[1] + 25];
        expect(Math.abs(dx) >= 47 || Math.abs(dy) >= 39).toBe(true);
      }
    }
  });

  it("try the other end of the river when one mill site is off the sheet or under water", () => {
    // Bug: the upstream site taken without asking whether it can be built on.
    const flat = testGround({ river: RIVER });
    const cut: Ground = { ...flat, bounds: { ...flat.bounds, x0: -100 } };
    const flooded: Ground = { ...flat, waterGap: (x, y) => (x < -100 ? 0 : flat.waterGap(x, y)) };
    for (const ground of [cut, flooded]) {
      const claims = claimsOn(ground, { pins: [pin("m", "market", 0, -95)] });
      expect(of(claims, "mill")).toHaveLength(1);
      expect(of(claims, "mill")[0].at[0]).toBeGreaterThanOrEqual(150);
    }
  });

  it("put mill and docks on the town's bank, facing the water", () => {
    // Bug: the far bank, the docks upstream, or the wheel turned landward.
    const towns = SEEDS.flatMap((seed) => [-95, 95].map((y) => ({ seed, pins: [pin("m", "market", 0, y)] })));
    for (const town of towns) {
      const ground = testGround({ river: RIVER });
      const claims = claimsOn(ground, town);
      const crossing = claims.frame.crossing ?? [NaN, NaN];
      const [mill] = of(claims, "mill");
      const [docks] = of(claims, "docks");
      expect(Math.abs(mill.at[0] - crossing[0])).toBeGreaterThanOrEqual(150);
      expect(Math.abs(mill.at[0] - crossing[0])).toBeLessThanOrEqual(210);
      expect(docks.at[0] - crossing[0]).toBeGreaterThanOrEqual(60);
      expect(docks.at[0] - crossing[0]).toBeLessThanOrEqual(140);
      for (const l of [mill, docks]) {
        expect(ground.side(...l.at)).toBe(claims.frame.side);
        // Local +y after the turn is (-sin, cos).
        const ahead: [number, number] = [l.at[0] - 3 * Math.sin(l.angle), l.at[1] + 3 * Math.cos(l.angle)];
        expect(ground.waterGap(...ahead)).toBeLessThan(ground.waterGap(...l.at));
      }
    }
  });

  it("build no mill or docks without a river", () => {
    // Bug: a mill standing in a dry field.
    for (const seed of SEEDS) {
      const claims = claimsOn(testGround(), { seed });
      expect(of(claims, "mill")).toEqual([]);
      expect(of(claims, "docks")).toEqual([]);
    }
  });

  it("set the hall against a long edge of the plaza, outside it", () => {
    // Bug: the hall on the short end, or standing in the market.
    const claims = claimsOn(testGround());
    const [hall] = of(claims, "hall");
    const [cx, cy] = claims.frame.centre;
    // With no river the plaza's long edges run east to west.
    expect(Math.abs(hall.at[1] - cy)).toBeCloseTo(27, 6);
    expect(Math.abs(hall.at[0] - cx)).toBeLessThanOrEqual(27);
  });

  it("date their forms in raw time", () => {
    // Bug: born-clock numbers or swapped stages reaching the clock.
    const claims = claimsOn(testGround({ river: RIVER }));
    const dates = Object.fromEntries(claims.landmarks.map((l) => [l.kind, l.stages.map((s) => [s.form, s.born])]));
    expect(dates).toEqual({
      temple: [["shrine", 0.03], ["temple", 0.3]],
      keep: [["motte", 0.3], ["keep", 0.45]],
      mill: [["mill", 0.05]],
      well: [["well", 0]],
      hall: [["hall", 0.5]],
      guildhall: [["guildhall", 0.62]],
      docks: [["docks", 0.42]],
    });
    expect(claims.square.stages.map((s) => [s.kind, s.born])).toEqual([["green", 0.22], ["market", 0.5]]);
  });
});

describe("the green", () => {
  const area = (ring: readonly (readonly number[])[]) =>
    Math.abs(ring.reduce((sum, p, i) => sum + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)) / 2;

  it("is a modest irregular patch inside the market that grows from it, on the same ground", () => {
    // Bug: the green drawn as the market's whole 54 by 38 m rectangle, one big pale box on a hamlet.
    for (const seed of SEEDS) {
      const [green, market] = claimsOn(testGround({ river: RIVER }), { seed }).square.stages;
      expect(green.kind).toBe("green");
      expect(area(green.ring) / area(market.ring), `${seed}`).toBeLessThanOrEqual(0.45);
      expect(area(green.ring) / area(market.ring), `${seed}`).toBeGreaterThanOrEqual(0.1);
      expect(green.ring.length, `${seed}`).toBeGreaterThanOrEqual(7);
      for (const [x, y] of green.ring) expect(pointInRing(market.ring, x, y), `${seed}`).toBe(true);
    }
  });

  it("is the same on every build of a seed and another shape for another seed", () => {
    // Bug: a green drawn from a running sequence, or one every town shares.
    const rings = SEEDS.map((seed) => JSON.stringify(claimsOn(testGround(), { seed }).square.stages[0].ring));
    expect(SEEDS.map((seed) => JSON.stringify(claimsOn(testGround(), { seed }).square.stages[0].ring))).toEqual(rings);
    expect(new Set(rings).size).toBe(SEEDS.length);
  });
});

describe("a keep on a painted cliff", { timeout: 120_000 }, () => {
  // The unpainted town of a seed is built once and shared by every case: it is the same pure build each time, and the
  // cliff cases only ever read it (its keep, its centre), so rebuilding it per case was most of the cost.
  const plain = new Map<number, ReturnType<typeof generateTown>>();
  const whole = (seed: number, strokes: Stroke<TownStrokeKind>[] = []) => {
    if (strokes.length > 0) return generateTown(recipe({ seed, strokes, population: 2600, fortification: 0.5 }));
    let made = plain.get(seed);
    if (!made) plain.set(seed, (made = generateTown(recipe({ seed, strokes, population: 2600, fortification: 0.5 }))));
    return made;
  };
  /** A straight cliff 140 m long across the spot where the unpainted town's keep stands, turned `turn` quarters, its crest line, and the model. */
  function cliffTown(seed: number, turn: number) {
    const keep = whole(seed).landmarks.find((l) => l.kind === "keep");
    if (!keep) throw new Error("no keep to paint a cliff over");
    const [kx, ky] = keep.at;
    const [dx, dy] = [[70, 0], [0, 70], [-70, 0], [0, -70]][turn];
    const mark: Stroke<TownStrokeKind> = {
      id: "c",
      kind: "cliff",
      radius: 40,
      paths: [[[Math.round(kx - dx), Math.round(ky - dy)], [Math.round(kx + dx), Math.round(ky + dy)]]],
    };
    return { mark, model: whole(seed, [mark]), crest: cliffEdges([mark])[0].points as Point[] };
  }

  it("stands within 35 m of the crest, on its high side, with its buildings off the face", () => {
    // Bug: the keep picking the highest of forty random spots and never noticing the cliff the DM painted over it,
    // so the castle sits on a plain beside it (measured 51 to 450 m from the crest); or standing on the face.
    // A keep stands where the unpainted town put it unless the paint reaches it (#1456: a stroke moves nothing beyond its
    // reach), so the cliff is painted across that spot. It also clears the ground round it, which a full 50 m disc cannot fit beside.
    const bad: string[] = [];
    let tried = 0;
    for (const seed of [7, 21, 13]) {
      for (const turn of [0, 1, 2, 3]) {
        const { model, crest } = cliffTown(seed, turn);
        const keep = model.landmarks.find((l) => l.kind === "keep");
        if (!keep) {
          bad.push(`${seed}: no keep`);
          continue;
        }
        tried++;
        const gap = nearestOnPolyline(crest, keep.at[0], keep.at[1]).distance;
        if (gap > 35) bad.push(`${seed} turn ${turn}: ${gap.toFixed(0)} m from the crest`);
        // The crest is straight here: one side of its chord is the face, and the donjon stays off it.
        const [a, b] = [crest[0], crest[crest.length - 1]];
        const side = ([x, y]: Point) => Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]));
        const donjon = keep.stages[keep.stages.length - 1].parts.find((p) => p.role === "donjon");
        for (const p of donjon?.ring ?? []) if (side(p) !== side(keep.at)) bad.push(`${seed} turn ${turn}: donjon over the crest`);
      }
    }
    expect(bad).toEqual([]);
    expect(tried).toBe(12);
  });

  // Only the cases that fail with the footprint guard removed: water at any gap and clear at 50 m passed either way.
  it.each([
    ["clear", 20],
    ["cliff", 20],
    ["cliff", 50],
    ["cliff", 90],
  ] as const)("keeps the keep exactly where it stands when a %s stroke stops %i m short of it", (kind, gap) => {
    // Bug: the keep re-sited, or gone, because it lay in the seam band (stroke radius + 100 m, a cliff's 3r + 100) round
    // a stroke that does not cover it. Maintainer rule: paint moves nothing it does not touch.
    const bad: string[] = [];
    for (const seed of [7, 21, 13]) {
      const keep = whole(seed).landmarks.find((l) => l.kind === "keep");
      if (!keep) throw new Error("no keep");
      const [kx, ky] = keep.at;
      // The stroke's edge stands `gap` metres off the keep's whole footprint (buildings and curtain), on its +y side.
      const reach = Math.max(...keep.stages.flatMap((st) => [...st.parts.flatMap((part) => part.ring), ...(st.enclosure?.ring ?? [])].map((q) => q[1] - ky)));
      const d = Math.max(0, reach) + 40 + gap;
      const mark: Stroke<TownStrokeKind> = { id: "s", kind, radius: 40, paths: [[[Math.round(kx - 70), Math.round(ky + d)], [Math.round(kx + 70), Math.round(ky + d)]]] };
      const painted = whole(seed, [mark]).landmarks.find((l) => l.kind === "keep");
      if (!painted) bad.push(`${seed}: keep gone`);
      else if (JSON.stringify([painted.at, painted.stages]) !== JSON.stringify([keep.at, keep.stages])) bad.push(`${seed}: keep moved`);
    }
    expect(bad).toEqual([]);
  });

  it("re-sites the keep when a stroke does cover its footprint (the guard is not a blanket freeze)", () => {
    // Bug: the stops-short rule keeping every landmark, so a pond painted over the keep left the castle standing in the water.
    const keep = whole(13).landmarks.find((l) => l.kind === "keep");
    if (!keep) throw new Error("no keep");
    const [kx, ky] = keep.at;
    const mark: Stroke<TownStrokeKind> = { id: "s", kind: "water", radius: 40, paths: [[[Math.round(kx - 70), Math.round(ky)], [Math.round(kx + 70), Math.round(ky)]]] };
    const painted = whole(13, [mark]).landmarks.find((l) => l.kind === "keep");
    expect(painted === undefined || JSON.stringify(painted.at) !== JSON.stringify(keep.at)).toBe(true);
  });

  it("is the same keep as before for a town with no cliff, and for a cliff far out of the keep's ring", () => {
    // Bug: the crest search disturbing every town that has no cliff painted in reach.
    for (const seed of [7, 21, 13]) {
      const [cx, cy] = whole(seed).centre;
      const far: Stroke<TownStrokeKind> = { id: "c", kind: "cliff", radius: 20, paths: [[[cx + 560, cy + 560], [cx + 640, cy + 560]]] };
      const keepOf = (m: ReturnType<typeof whole>) => m.landmarks.find((l) => l.kind === "keep")?.at;
      const bare = keepOf(whole(seed));
      expect(keepOf(whole(seed, [far])), `${seed}`).toEqual(bare);
    }
  });
});
