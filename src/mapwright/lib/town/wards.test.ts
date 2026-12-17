import { describe, expect, it } from "vitest";
import type { Frame, Ground } from "@/mapwright/lib/town/stageTypes";
import { testGround } from "@/mapwright/lib/town/testGround";
import { assignWards } from "@/mapwright/lib/town/wards";
import { NEVER, type Block, type Landmark, type LandmarkKind, type Lot, type Wall } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** A town out to 600 m, or with `raw` the same raw time everywhere (9 leaves no residential seeds). */
function frame(options: { centre?: Point; crossing?: Point; raw?: number } = {}): Frame {
  const { centre = [0, 0], crossing = null, raw } = options;
  const s = (x: number, y: number) => raw ?? Math.sqrt(x * x + y * y) / 500;
  return { centre, crossing, tan: [1, 0], nrm: [0, 1], side: 1, sBase: s, sAt: s };
}

function lot(x: number, y: number, born = 0.5): Lot {
  const frontage: [Point, Point] = [[x - 2, y], [x + 2, y]];
  return { id: `l${x}_${y}`, ring: [], frontage, road: "r", block: null, ward: null, garden: null, born };
}

/** A lot every 60 m, out to 600 m. */
const spread: Lot[] = [];
for (let x = -600; x <= 600; x += 60) for (let y = -600; y <= 600; y += 60) spread.push(lot(x, y));

function landmark(kind: LandmarkKind, at: Point, born = 0.3): Landmark {
  const stages = [{ form: kind, parts: [], born }];
  return { id: kind, kind, at, angle: 0, radius: 20, pin: null, stages };
}

function block(x: number, y: number): Block {
  const ring: Point[] = [[x - 10, y - 10], [x + 10, y - 10], [x + 10, y + 10], [x - 10, y + 10]];
  return { id: `b${x}`, ring, born: 0.2, gone: NEVER, parent: null, ward: null, locked: false };
}

function wards(over: Partial<Parameters<typeof assignWards>[0]> = {}) {
  return assignWards({
    seed: 1456,
    frame: frame(),
    ground: testGround(),
    landmarks: [],
    walls: [],
    lots: spread,
    blocks: [],
    lockRings: [],
    nuclei: [],
    ...over,
  });
}

const wardOf = (result: ReturnType<typeof wards>, id: string) => {
  const ward = result.lots.find((l) => l.id === id)?.ward;
  return result.wards.find((w) => w.id === ward);
};

const gap = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

describe("assignWards", () => {
  it("gives every lot and block a ward that is listed, leaving the inputs alone", () => {
    // Bug: a lot or block pointing at a ward that was dropped, or the caller's objects written to.
    const blocks = [block(0, 0), block(1200, 1200)];
    const result = wards({ blocks });
    const ids = new Set(result.wards.map((w) => w.id));
    expect(ids.size).toBe(result.wards.length);
    expect(result.wards.length).toBeGreaterThan(5);
    for (const item of [...result.lots, ...result.blocks]) expect(ids.has(item.ward ?? "none")).toBe(true);
    expect([spread[0].ward, blocks[0].ward]).toEqual([null, null]);
  });

  it("makes a small centre along a road a suburb of its own", () => {
    // Bug: a cluster far out took the name of whatever lattice seed lay nearest, or none at all.
    const out: Lot[] = Array.from({ length: 10 }, (_, i) => lot(900 + i * 4, 900));
    const far = lot(1150, 900);
    const result = wards({ lots: [...spread, ...out, far], nuclei: [{ x: 910, y: 900, radius: 100 }] });
    const home = wardOf(result, out[0].id);
    expect([home?.kind, home?.seed, home?.born]).toEqual(["suburb", [910, 900], 0.5]);
    // Bug: a small centre owned all the open country beyond it, and its name landed in a field.
    expect(wardOf(result, far.id)?.id).not.toBe(home?.id);
  });

  it("keeps a block out of a ward that was dropped for having no lots", () => {
    // Bug: a block taking the nearest seed although no lot made it a ward.
    const result = wards({
      frame: frame({ raw: 9 }),
      landmarks: [landmark("docks", [300, 0])],
      lots: [lot(10, 0)],
      blocks: [block(300, 0)],
    });
    expect(result.wards.map((w) => w.kind)).toEqual(["market"]);
    expect(result.blocks[0].ward).toBe(result.wards[0].id);
  });

  it("sends a lot over the river to the near bank only when it is far nearer", () => {
    // Bug: the river ignored, or treated as a wall nothing crosses.
    const input = {
      ground: testGround({ river: { y: 0, halfWidth: 10 } }),
      landmarks: [landmark("temple", [0, -60])],
      lots: [lot(0, 40)],
    };
    const near = wards({ ...input, frame: frame({ centre: [0, 300], raw: 9 }) });
    expect(wardOf(near, "l0_40")?.kind).toBe("market");
    const far = wards({ ...input, frame: frame({ centre: [0, 600], raw: 9 }) });
    expect(wardOf(far, "l0_40")?.kind).toBe("temple");
  });

  it("changes only the neighbourhood of a temple that is moved", () => {
    // Bug: seeds or ids numbered in sequence, so one pin renames the whole town.
    const before = wards({ landmarks: [landmark("temple", [-300, 0])] });
    const after = wards({ landmarks: [landmark("temple", [300, 0])] });
    const changed = before.lots.filter((l, i) => l.ward !== after.lots[i].ward);
    expect(changed.length).toBeGreaterThan(0);
    for (const l of changed) {
      const at: Point = [l.frontage[0][0] + 2, l.frontage[0][1]];
      expect(Math.min(gap(at, [-300, 0]), gap(at, [300, 0]))).toBeLessThan(400);
    }
  });

  it("stands residential seeds off the special ones and inside the town", () => {
    // Bug: a plain ward splitting the temple's own ground, or one far out in the fields.
    const temple: Point = [240, 0];
    const result = wards({ landmarks: [landmark("temple", temple)] });
    const plain = result.wards.filter((w) => w.kind === "residential");
    expect(plain.length).toBeGreaterThan(3);
    for (const w of plain) {
      expect(Math.min(gap(w.seed, temple), gap(w.seed, [0, 0]))).toBeGreaterThanOrEqual(150);
      expect(gap(w.seed, [0, 0])).toBeLessThanOrEqual(600);
    }
  });

  it("dates a ward by its eighth oldest lot", () => {
    // Bug: the first lot, the last, or the eighth as listed.
    const dates = [0.9, 0.2, 0.8, 0.1, 0.7, 0.3, 0.6, 0.4, 0.5];
    const lots = dates.map((born, i) => lot(i * 5, 0, born));
    const only = frame({ raw: 9 });
    expect(wards({ frame: only, lots, landmarks: [] }).wards[0].born).toBe(0);
    const docks = [landmark("docks", [0, 200])];
    const at = (list: Lot[]) =>
      wards({ frame: only, landmarks: docks, lots: list.map((l) => lot(l.frontage[0][0] + 2, 200, l.born)) })
        .wards.find((w) => w.kind === "docks")?.born;
    expect(at(lots)).toBe(0.8);
    expect(at(lots.slice(0, 7))).toBe(NEVER);
  });

  it("keeps market, temple and castle without lots, dated by their landmark", () => {
    // Bug: an empty temple ward vanishing, or waiting for houses; a keep never built still taking a ward.
    const result = wards({
      frame: frame({ raw: 9 }),
      lots: [],
      landmarks: [
        landmark("temple", [300, 0], 0.4),
        landmark("keep", [-300, 0], 0.6),
        landmark("mill", [0, 300]),
        landmark("temple", [0, -300], NEVER),
      ],
    });
    expect(result.wards.map((w) => [w.kind, w.born])).toEqual([
      ["castle", 0.6],
      ["market", 0],
      ["temple", 0.4],
    ]);
  });

  it("makes crafts wards at the mill and the guildhall", () => {
    // Bug: a workshop landmark mapped to no ward.
    const result = wards({
      frame: frame({ raw: 9 }),
      landmarks: [landmark("mill", [300, 0]), landmark("guildhall", [-300, 0])],
      lots: [lot(300, 0), lot(-300, 0)],
    });
    expect(result.wards.map((w) => w.kind)).toEqual(["crafts", "market", "crafts"]);
  });

  it("seeds suburbs outside the outer wall's gates and across the crossing", () => {
    // Bug: a suburb inside the gate, at an inner gate, or on the centre's bank.
    const wall = (ring: number, x: number): Wall => ({
      id: `w${ring}`,
      kind: "stone",
      ring,
      born: 0.5,
      runs: [],
      towers: [],
      gates: [
        { at: [x, 0], angle: Math.PI / 2, road: "r", pin: null },
        { at: [-x, 0], angle: Math.PI / 2, road: "r", pin: null },
      ],
    });
    const result = wards({
      frame: frame({ crossing: [0, -100], raw: 9 }),
      walls: [wall(0, 100), wall(1, 300)],
      lots: [lot(340, 0), lot(-340, 0), lot(0, -220), lot(140, 0)],
    });
    const seeds = result.wards.filter((w) => w.kind === "suburb").map((w) => w.seed.map(Math.round));
    expect(seeds).toEqual([
      [0, -220],
      [-340, 0],
      [340, 0],
    ]);
  });

  it("puts slums on low ground by the water, between the core and the edge", () => {
    // Bug: any one of the three conditions dropped.
    const ground: Ground = { ...testGround({ heightAt: (_x, y) => y }), waterGap: (x) => (x < 0 ? 50 : 500) };
    const result = wards({ ground, frame: frame({ raw: 0.6 }) });
    const slums = result.wards.filter((w) => w.kind === "slums");
    const plain = result.wards.filter((w) => w.kind === "residential");
    expect(slums.length).toBeGreaterThan(2);
    for (const w of slums) expect([w.seed[0] < 0, w.seed[1] < 100]).toEqual([true, true]);
    expect(plain.some((w) => w.seed[0] < 0 && w.seed[1] > 0)).toBe(true);
    expect(plain.some((w) => w.seed[0] > 0 && w.seed[1] < 0)).toBe(true);
    for (const raw of [0.4, 0.9]) {
      expect(wards({ ground, frame: frame({ raw }) }).wards.some((w) => w.kind === "slums")).toBe(false);
    }
  });

  it("locks the blocks whose middle lies in a locked ring", () => {
    // Bug: every block locked, or none.
    const ring: Point[] = [[-50, -50], [50, -50], [50, 50], [-50, 50]];
    const result = wards({ blocks: [block(40, 0), block(200, 0)], lockRings: [ring] });
    expect(result.blocks.map((b) => b.locked)).toEqual([true, false]);
  });
});
