import { describe, expect, it } from "vitest";
import { drawnTown, key, nearLine, plainTown } from "@/mapwright/lib/town/drawnWardKit";
import { direction } from "@/mapwright/lib/trig";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { DRAWN_RING_BASE, WALL_REACH } from "@/mapwright/lib/town/drawnWalls";
import { OUTSIDE_GATE } from "@/mapwright/lib/town/wards";
import type { TownModel, Wall } from "@/mapwright/public/town";
import type { DrawnWall, Point } from "@/mapwright/public/types";

const SEEDS = [1456, 7, 99];
const OUTER = 2;

const outerOf = (town: TownModel): Wall => {
  const wall = town.walls.find((w) => w.ring === OUTER && w.drawnId === undefined);
  if (!wall) throw new Error("the town has no outer ring");
  return wall;
};

/** `count` vertices of the outer ring's longest run, pushed `out` metres away from the centre: a stretch a DM would redraw. */
function stretchOf(town: TownModel, from: number, count: number, out: number): Point[] {
  const run = outerOf(town).runs.reduce((a, b) => (b.length > a.length ? b : a));
  const [cx, cy] = town.centre;
  return run.slice(from, from + count).map(([x, y]): Point => {
    const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
    return [x + ((x - cx) / d) * out, y + ((y - cy) / d) * out];
  });
}

const open = (id: string, points: Point[], kind: DrawnWall["kind"] = "stone"): DrawnWall => ({ id, kind, closed: false, points });
const allPoints = (town: TownModel, ring: (r: number) => boolean) => town.walls.filter((w) => ring(w.ring)).flatMap((w) => w.runs.flat());

describe("a drawn stretch of wall", { timeout: 120_000 }, () => {
  it.each(SEEDS)("stands where it is drawn and the generated ring gives way to it (seed %i)", (seed) => {
    // Bug: the drawn wall ignored, or laid beside the ring it was meant to replace.
    const plain = plainTown(seed);
    const line = stretchOf(plain, 3, 6, 25);
    const town = drawnTown(seed, { walls: [open("a", line)] });
    const mine = town.walls.find((w) => w.drawnId === "a");
    expect(mine).toBeDefined();
    // (the model is rounded to centimetres, so a drawn point is found to within one)
    for (const p of line) expect(Math.min(...(mine?.runs ?? []).map((run) => nearLine(run, p)))).toBeLessThan(0.02);
    // The generated vertices the line spans are gone from the ring: it does not run on beside the drawn wall.
    const inside = outerOf(plain).runs.flat().filter((p) => nearLine(line, p) < 30 && nearLine(line.slice(1, -1), p) < 30);
    expect(inside.length).toBeGreaterThan(1);
    const ring = new Set(outerOf(town).runs.flat().map(key));
    for (const p of inside) expect(ring.has(key(p))).toBe(false);
  });

  it.each(SEEDS)("moves nothing of the ring beyond its reach of the line (seed %i)", (seed) => {
    // Bug: a wall change that reaches far from the drawn stretch (the ring rebuilt, not cut).
    const plain = plainTown(seed);
    const line = stretchOf(plain, 3, 6, 25);
    const town = drawnTown(seed, { walls: [open("a", line)] });
    const was = allPoints(plain, (r) => r < DRAWN_RING_BASE);
    const now = new Set(allPoints(town, (r) => r < DRAWN_RING_BASE).map(key));
    const far = was.filter((p) => nearLine(line, p) > WALL_REACH);
    expect(far.length).toBeGreaterThan(10);
    for (const p of far) expect(now.has(key(p))).toBe(true);
    // And nothing new came into the ring away from the line.
    const before = new Set(was.map(key));
    for (const p of allPoints(town, (r) => r < DRAWN_RING_BASE)) if (!before.has(key(p))) expect(nearLine(line, p)).toBeLessThanOrEqual(WALL_REACH);
    // The towns generated far from the wall are the same town: the outer ring is still one ring with its own date.
    expect(outerOf(town).born).toBeCloseTo(outerOf(plain).born, 2);
  });

  it("takes the material it is drawn in, the one the ring is not", () => {
    // Bug: a drawn palisade drawn as the ring's own stone (or the reverse).
    const plain = plainTown(1456);
    const other = outerOf(plain).kind === "stone" ? "palisade" : "stone";
    const town = drawnTown(1456, { walls: [open("a", stretchOf(plain, 3, 6, 25), other)] });
    expect(town.walls.find((w) => w.drawnId === "a")?.kind).toBe(other);
    expect(outerOf(town).kind).toBe(outerOf(plain).kind);
  });

  it("stands from the date of the ring it replaces", () => {
    // Bug: a stretch standing before the ring it is part of, or after it.
    const plain = plainTown(1456);
    const town = drawnTown(1456, { walls: [open("a", stretchOf(plain, 3, 6, 25))] });
    // The clock is ranked over the houses, and the wall's footprint moves a few, so the date is the town's own ring's.
    expect(town.walls.find((w) => w.drawnId === "a")?.born).toBe(outerOf(town).born);
    expect(outerOf(town).born).toBeCloseTo(outerOf(plain).born, 2);
  });

  it("gets a gate where a road crosses it", () => {
    // Bug: gates missing from a drawn wall.
    const plain = plainTown(1456);
    // A stretch with an arterial through it: the drawn line leaves the ring where a gate was.
    const gate = outerOf(plain).gates[0];
    const run = outerOf(plain).runs.reduce((a, b) => (b.length > a.length ? b : a));
    const at = run.findIndex((p) => Math.abs(p[0] - gate.at[0]) < 90 && Math.abs(p[1] - gate.at[1]) < 90);
    const town = drawnTown(1456, { walls: [open("a", stretchOf(plain, Math.max(0, at - 2), 5, 20))] });
    const mine = town.walls.find((w) => w.drawnId === "a");
    expect(mine).toBeDefined();
    let crossings = 0;
    for (const road of town.roads.filter((r) => r.kind !== "bridge")) {
      for (let i = 0; i + 1 < road.points.length; i++) {
        for (const run of mine?.runs ?? []) {
          for (let k = 0; k + 1 < run.length; k++) {
            const t = segmentHit(road.points[i], road.points[i + 1], run[k], run[k + 1]);
            if (t === null) continue;
            crossings++;
            const p: Point = [road.points[i][0] + (road.points[i + 1][0] - road.points[i][0]) * t, road.points[i][1] + (road.points[i + 1][1] - road.points[i][1]) * t];
            expect(mine?.gates.some((g) => Math.abs(g.at[0] - p[0]) < 13 && Math.abs(g.at[1] - p[1]) < 13)).toBe(true);
          }
        }
      }
    }
    expect(crossings).toBeGreaterThan(0);
  });
});

describe("a gate the DM pinned on a stretch the DM then redrew", { timeout: 120_000 }, () => {
  it("is a gate in the drawn wall", () => {
    // Bug: the pinned gate dropped with the stretch of ring it was on, and a "gate unmet" note raised for a gate the DM can see.
    const plain = plainTown(1456);
    const run = outerOf(plain).runs.reduce((a, b) => (b.length > a.length ? b : a));
    const [x, y] = run[5];
    const pins = [{ id: "g", kind: "gate" as const, x, y }];
    const line = stretchOf(plain, 3, 6, 25);
    const town = drawnTown(1456, { walls: [open("a", line)] }, { pins });
    expect(town.notes.some((n) => n.kind === "gate-unmet")).toBe(false);
    expect(town.walls.find((w) => w.drawnId === "a")?.gates.some((g) => g.pin === "g")).toBe(true);
  });
});

describe("a drawn wall that strays from the ring", { timeout: 120_000 }, () => {
  it("does not replace a stretch of ring that runs far from the line: it stands beside it", () => {
    // Bug: a chord drawn between two ends of a ring cutting out the whole far side of it (and moving it a kilometre away).
    const plain = plainTown(1456);
    const run = outerOf(plain).runs.reduce((a, b) => (b.length > a.length ? b : a));
    const chord: Point[] = [run[2], run[Math.floor(run.length / 2)]];
    const town = drawnTown(1456, { walls: [open("chord", chord)] });
    expect(JSON.stringify(town.walls.filter((w) => w.drawnId === undefined))).toBe(JSON.stringify(plain.walls));
    expect(town.walls.find((w) => w.drawnId === "chord")?.ring).toBe(DRAWN_RING_BASE);
  });
});

describe("a drawn stretch of the outer ring and the suburbs outside its gates", { timeout: 120_000 }, () => {
  it("keeps the suburb at the gate it replaced: a gate the DM's wall carries seeds one as before", () => {
    // Bug: the suburb outside a gate lost with the stretch of ring its gate was on, its lots dealt to the wards beside it.
    const plain = plainTown(1456);
    const gate = outerOf(plain).gates[0];
    const run = outerOf(plain).runs.reduce((a, b) => (b.length > a.length ? b : a));
    const at = run.findIndex((p) => Math.abs(p[0] - gate.at[0]) < 90 && Math.abs(p[1] - gate.at[1]) < 90);
    const town = drawnTown(1456, { walls: [open("a", stretchOf(plain, Math.max(0, at - 2), 5, 20))] });
    const mine = town.walls.find((w) => w.drawnId === "a");
    expect(mine?.follows).toBe(OUTER);
    expect(mine?.gates.length).toBeGreaterThan(0);
    // A suburb stands OUTSIDE_GATE out from the drawn wall's gate, as one did from the gate it replaced. (The old
    // suburb is not lost either: lots beyond the stretch's reach keep the ward the baseline gave them, so the count
    // may grow by the one the new gate seeds, and never shrink.)
    const seeds = town.wards.filter((w) => w.kind === "suburb").map((w) => w.seed);
    const gateAt = mine?.gates[0].at as Point;
    const out = (p: Point) => Math.abs(Math.sqrt((p[0] - gateAt[0]) * (p[0] - gateAt[0]) + (p[1] - gateAt[1]) * (p[1] - gateAt[1])) - OUTSIDE_GATE);
    expect(seeds.some((s) => out(s) < 0.5)).toBe(true);
    expect(seeds.length).toBeGreaterThanOrEqual(plain.wards.filter((w) => w.kind === "suburb").length);
  });
});

describe("a closed drawn wall", { timeout: 120_000 }, () => {
  /** The outer ring's own points pushed out: a wall that goes where the ring goes. */
  const round = (town: TownModel, out: number): Point[] => {
    const run = outerOf(town).runs.reduce((a, b) => (b.length > a.length ? b : a));
    const [cx, cy] = town.centre;
    return run.slice(0, -1).map(([x, y]): Point => {
      const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
      return [x + ((x - cx) / d) * out, y + ((y - cy) / d) * out];
    });
  };

  it("replaces the whole ring it goes round, and takes its number and date", () => {
    // Bug: the generated ring left standing inside the drawn one.
    const plain = plainTown(1456);
    const ring = round(plain, 40);
    const town = drawnTown(1456, { walls: [{ id: "c", kind: "palisade", closed: true, points: ring }] });
    const standing = town.walls.filter((w) => w.ring === OUTER);
    expect(standing).toHaveLength(1);
    expect(standing[0].drawnId).toBe("c");
    expect(standing[0].kind).toBe("palisade");
    expect(standing[0].born).toBeCloseTo(outerOf(plain).born, 2);
    // The inner rings are the generator's still, whole: no vertex of theirs is lost (their gates may fall a little otherwise).
    const inner = (model: TownModel) => new Set(model.walls.filter((w) => w.ring < OUTER).flatMap((w) => w.runs.flat()).map(key));
    for (const p of inner(plain)) expect(inner(town).has(p)).toBe(true);
  });

  it("keeps the houses out of its footprint and cuts its gates where roads cross it", () => {
    // Bug: houses built across the wall; no gate where a road crosses it.
    const plain = plainTown(1456);
    const ring = round(plain, -70);
    const town = drawnTown(1456, { walls: [{ id: "c", kind: "stone", closed: true, points: ring }] });
    const wall = town.walls.find((w) => w.drawnId === "c");
    expect(wall).toBeDefined();
    const line = [...ring, ring[0]];
    const centres = town.buildings.map((b) => b.parts[0].ring.reduce((s, p) => [s[0] + p[0] / b.parts[0].ring.length, s[1] + p[1] / b.parts[0].ring.length], [0, 0]));
    expect(Math.min(...centres.map((c) => nearLine(line, c as Point)))).toBeGreaterThan(6);
    // The same houses stand across that line in the town without it: the test could fail.
    const was = plain.buildings.map((b) => b.parts[0].ring[0]);
    expect(Math.min(...was.map((p) => nearLine(line, p)))).toBeLessThan(6);
    expect(wall?.gates.length).toBeGreaterThan(0);
  });
});

describe("a closed drawn wall is the DM's version of a whole circuit (18 Dec ruling)", { timeout: 120_000 }, () => {
  /** A circuit drawn by hand round the town: 24 vertices at `base` metres from the centre plus 40 to 300 m, nowhere near the old line. */
  const sloppy = (town: TownModel, base = 1000): Point[] => {
    const offsets = [40, 300, 300, 220, 120, 300];
    return Array.from({ length: 24 }, (_, i): Point => {
      const [c, sn] = direction((2 * Math.PI * i) / 24);
      const r = base + offsets[i % offsets.length];
      return [town.centre[0] + r * c, town.centre[1] + r * sn];
    });
  };
  const generated = (town: TownModel, ring: number) => town.walls.filter((w) => w.ring === ring && w.drawnId === undefined);

  it.each([7, 1456])("leaves no point of the ring it follows standing, and the other rings untouched (seed %i)", (seed) => {
    // Bug: points of the generated ring left standing wherever the DM drew more than 150 m off the old line: two circuits side by side.
    const plain = plainTown(seed);
    const points = sloppy(plain);
    const town = drawnTown(seed, { walls: [{ id: "c", kind: "stone", closed: true, points }] });
    expect(generated(town, OUTER)).toHaveLength(0);
    const mine = town.walls.filter((w) => w.drawnId === "c");
    expect(mine).toHaveLength(1);
    expect(mine[0].ring).toBe(OUTER);
    expect(mine[0].born).toBeCloseTo(outerOf(plain).born, 2);
    for (const ring of [0, 1]) expect(JSON.stringify(generated(town, ring).map((w) => w.runs))).toBe(JSON.stringify(generated(plain, ring).map((w) => w.runs)));
  });

  it("is simply added when it follows no ring: a circuit well outside them all", () => {
    // Bug: an extra outer circuit eating the outermost ring because it is the nearest one.
    const plain = plainTown(1456);
    const far = sloppy(plain, 2400);
    const town = drawnTown(1456, { walls: [{ id: "c", kind: "stone", closed: true, points: far }] });
    expect(generated(town, OUTER)).toHaveLength(1);
    expect(town.walls.find((w) => w.drawnId === "c")?.ring).toBe(DRAWN_RING_BASE);
  });
});

describe("an open drawn wall stays local however far its body strays", { timeout: 120_000 }, () => {
  it("leaves the whole ring standing when only its ends touch the ring", () => {
    // Bug: the closed-wall rule (replace the whole ring) applied to an open wall.
    const plain = plainTown(7);
    const run = outerOf(plain).runs.reduce((a, b) => (b.length > a.length ? b : a));
    const [cx, cy] = plain.centre;
    const bulge = run.slice(3, 9).map(([x, y], i, all): Point => {
      const out = i === 0 || i === all.length - 1 ? 20 : 250;
      const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
      return [x + ((x - cx) / d) * out, y + ((y - cy) / d) * out];
    });
    const town = drawnTown(7, { walls: [open("o", bulge)] });
    expect(JSON.stringify(town.walls.filter((w) => w.drawnId === undefined))).toBe(JSON.stringify(plain.walls));
  });
});

describe("an open drawn wall that goes most of the way round a ring still replaces none of it whole", { timeout: 120_000 }, () => {
  it("leaves the ring standing when the wall is nearly a circuit but not closed", () => {
    // Bug: an open wall judged by the closed-wall rule because it runs near the whole ring: the DM left a gap, so it is not their circuit.
    const plain = plainTown(7);
    const [cx, cy] = plain.centre;
    const points = Array.from({ length: 21 }, (_, i): Point => {
      const [c, sn] = direction((2 * Math.PI * i) / 24);
      const r = 1000 + (i % 2 === 0 ? 60 : 250);
      return [cx + r * c, cy + r * sn];
    });
    const town = drawnTown(7, { walls: [open("o", points)] });
    expect(JSON.stringify(town.walls.filter((w) => w.drawnId === undefined && w.ring === OUTER).map((w) => w.runs))).toBe(
      JSON.stringify(plain.walls.filter((w) => w.ring === OUTER).map((w) => w.runs)),
    );
  });
});

describe("a drawn wall with no ring to replace", { timeout: 120_000 }, () => {
  it("stands alone from the founding and leaves the generated walls as they were", () => {
    // Bug: a wall far from every ring dropped, or dated by a ring it is not part of.
    const plain = plainTown(1456);
    const far = [[900, -900], [1100, -900], [1100, -700]] as Point[];
    const town = drawnTown(1456, { walls: [open("lone", far, "palisade")] });
    const mine = town.walls.find((w) => w.drawnId === "lone");
    expect(mine?.ring).toBe(DRAWN_RING_BASE);
    expect(mine?.born).toBe(0);
    expect(mine?.kind).toBe("palisade");
    expect(JSON.stringify(town.walls.filter((w) => w.drawnId === undefined))).toBe(JSON.stringify(plain.walls));
  });

  it("is the town it always was when nothing is drawn", () => {
    // Bug: the drawn path changing a town that has none.
    const plain = plainTown(1456);
    expect(JSON.stringify(drawnTown(1456, {}))).toBe(JSON.stringify(plain));
  });
});
