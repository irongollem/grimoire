/*
 * Whole circuits and walls with no ring to replace (#1456): when a drawn wall takes a generated ring's place.
 */

import { describe, expect, it, vi } from "vitest";
import { drawnTown, key, nearLine, plainTown } from "@/mapwright/lib/town/drawnWardKit";
import { direction } from "@/mapwright/lib/trig";
import { DRAWN_RING_BASE } from "@/mapwright/lib/town/drawnWalls";
import type { TownModel, Wall } from "@/mapwright/public/town";
import type { DrawnWall, Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const OUTER = 2;

const outerOf = (town: TownModel): Wall => {
  const wall = town.walls.find((w) => w.ring === OUTER && w.drawnId === undefined);
  if (!wall) throw new Error("the town has no outer ring");
  return wall;
};

const open = (id: string, points: Point[], kind: DrawnWall["kind"] = "stone"): DrawnWall => ({ id, kind, closed: false, points });

describe("a closed drawn wall", { timeout: 60_000 }, () => {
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

describe("a closed drawn wall is the DM's version of a whole circuit (18 Dec ruling)", { timeout: 60_000 }, () => {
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

  it.each([1456])("leaves no point of the ring it follows standing, and the other rings untouched (seed %i)", (seed) => {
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

describe("an open drawn wall stays local however far its body strays", { timeout: 60_000 }, () => {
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

describe("an open drawn wall that goes most of the way round a ring still replaces none of it whole", { timeout: 60_000 }, () => {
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

describe("a drawn wall with no ring to replace", { timeout: 60_000 }, () => {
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
