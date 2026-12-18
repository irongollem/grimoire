import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { spyPen, subpathsOf, type SpyPen } from "@/mapwright/lib/ink/opList";
import {
  gatehouseStanding,
  houseBox,
  houseStanding,
  towerStanding,
  treeStanding,
  type HouseKind,
  type HouseSpec,
  type Kit,
} from "@/mapwright/lib/ink/standing";
import type { Box, Brush, Shape, WashStroke } from "@/mapwright/lib/ink/types";

interface Wash {
  points: number[];
  stroke: WashStroke;
}

function recordingBrush(): Brush & { washes: Wash[] } {
  const washes: Wash[] = [];
  return {
    washes,
    wash: (shape: Shape, stroke) => washes.push({ points: Array.from(shape.points), stroke }),
    flush: () => {},
  };
}

function kitOf(): { kit: Kit; pen: SpyPen; brush: ReturnType<typeof recordingBrush> } {
  const pen = spyPen();
  const brush = recordingBrush();
  return { kit: { pen, brush, furniture: proceduralFurniture, hand: HAND_SPECS.monk, mood: moodSpec(DEFAULT_MOOD, HAND_SPECS.monk), seed: 5, lit: () => {} }, pen, brush };
}

const KINDS: HouseKind[] = ["house", "farm", "hall", "church", "keep", "mill"];

function spec(kind: HouseKind, over: Partial<HouseSpec> = {}): HouseSpec {
  return { kind, x: 100, y: 200, size: 30, side: 1, key: 77, tone: 0.5, roof: "roof", door: 0.3, chimney: false, heavy: false, culture: "human", ...over };
}

function pointsOf(pen: SpyPen, brush: { washes: Wash[] }): [number, number][] {
  const all = [...pen.calls.map((c) => c.pts), ...brush.washes.map((w) => w.points)];
  return all.flatMap((pts) => Array.from({ length: pts.length / 2 }, (_, i): [number, number] => [pts[2 * i], pts[2 * i + 1]]));
}

const within = (box: Box, [x, y]: [number, number]) =>
  x >= box.x0 - 1e-3 && x <= box.x1 + 1e-3 && y >= box.y0 - 1e-3 && y <= box.y1 + 1e-3;

describe("a house stands inside the box it lifts off the ink", () => {
  it.each(KINDS.flatMap((kind) => ([1, -1] as const).map((side) => [kind, side] as const)))("%s facing %i", (kind, side) => {
    // Bug: a glyph drawn past its box, so old ink beside the house was not lifted and showed through its wall.
    const { kit, pen, brush } = kitOf();
    const s = spec(kind, { side, chimney: true });
    const stand = houseStanding(s, "h", [0, 0]);
    stand.draw(kit);
    expect(pointsOf(pen, brush).filter((p) => !within(stand.box, p))).toEqual([]);
    for (const path of stand.erase) {
      for (let i = 0; i < path.length; i += 2) expect(within(stand.box, [path[i], path[i + 1]])).toBe(true);
    }
  });

  it("puts the side run on the side the house faces", () => {
    // Bug: every house leaning one way, so a street read as a row of copies.
    const east = houseBox(spec("house", { side: 1 }));
    const west = houseBox(spec("house", { side: -1 }));
    expect(east.x1 - 100).toBeGreaterThan(100 - east.x0);
    expect(100 - west.x0).toBeGreaterThan(west.x1 - 100);
  });
});

describe("what a house is made of", () => {
  it("hides what is behind it before it is washed", () => {
    // Bug: roof wash laid before the paper, so the house behind showed through the one in front.
    const { kit, brush } = kitOf();
    houseStanding(spec("house"), "h", [0, 0]).draw(kit);
    const order = brush.washes.map((w) => w.stroke.pigment);
    expect(order[0]).toBe("paper");
    expect(brush.washes[0].stroke.knockout).toBe(true);
    expect(order.indexOf("roof")).toBeGreaterThan(0);
  });

  it("draws a house seen among a whole town heavier: firmer outline, a second roof colour, a shaded face", () => {
    // Bug: a city of pale specks, the houses inked and washed as lightly as a lone farmstead.
    const drawn = (heavy: boolean) => {
      const { kit, pen, brush } = kitOf();
      houseStanding(spec("house", { size: 20, heavy }), "h", [0, 0]).draw(kit);
      return {
        outline: Math.max(...pen.calls.filter((c) => c.kind === "edges").map((c) => c.stroke.weight)),
        washes: brush.washes.map((w) => `${w.stroke.id}:${w.stroke.pigment}`),
      };
    };
    expect(drawn(false).outline).toBe(1);
    expect(drawn(true).outline).toBe(2);
    expect(drawn(true).washes).toEqual(expect.arrayContaining(["standing-face:earth", "standing-roof-shade:rubric"]));
    expect(drawn(false).washes).not.toContain("standing-roof-shade:rubric");
  });

  it("makes a farm broader than a house of the same size", () => {
    // Bug: barns the size of cottages, so a farm did not read as one.
    const house = houseBox(spec("house"));
    const farm = houseBox(spec("farm"));
    expect(farm.x1 - farm.x0).toBeGreaterThan(house.x1 - house.x0);
  });

  it("raises a church above a house and gives it a spire and a rubric roof", () => {
    // Bug: the temple drawn as one more house, lost among them.
    const { kit, brush } = kitOf();
    const church = houseStanding(spec("church", { roof: "rubric" }), "c", [0, 0], true);
    church.draw(kit);
    const house = houseBox(spec("house"));
    expect(church.box.y0).toBeLessThan(house.y0 - 8);
    expect(brush.washes.filter((w) => w.stroke.pigment === "rubric")).toHaveLength(2);
  });

  it("draws a chimney only when the house has one", () => {
    // Bug: every house smoking, or none.
    const bare = kitOf();
    houseStanding(spec("house"), "h", [0, 0]).draw(bare.kit);
    const smoking = kitOf();
    houseStanding(spec("house", { chimney: true }), "h", [0, 0]).draw(smoking.kit);
    expect(smoking.pen.calls.length).toBe(bare.pen.calls.length + 1);
    expect(houseStanding(spec("house", { chimney: true }), "h", [0, 0]).erase).toHaveLength(2);
  });

  it("moves the door with its roll", () => {
    // Bug: every door dead centre, so rows of houses read as stamped.
    const doorX = (door: number) => {
      const { kit, pen } = kitOf();
      houseStanding(spec("house", { door }), "h", [0, 0]).draw(kit);
      return pen.calls.filter((c) => c.kind === "tick" && c.pts[0] === c.pts[2] && c.stroke.weight === 2).map((c) => c.pts[0]);
    };
    expect(doorX(-0.8)[0]).toBeLessThan(doorX(0.8)[0]);
  });

  it("is the same drawing twice", () => {
    // Bug: a draw that depends on a counter, so a redraw moves every hatch line.
    const one = kitOf();
    const two = kitOf();
    houseStanding(spec("house"), "h", [0, 0]).draw(one.kit);
    houseStanding(spec("house"), "h", [0, 0]).draw(two.kit);
    expect(one.pen.calls).toEqual(two.pen.calls);
  });
});

describe("towers and gatehouses", () => {
  it("lifts every part of a gatehouse and keeps its box over all of them", () => {
    // Bug: only the arch lifted, leaving the wall ink running through the towers.
    const { kit, pen, brush } = kitOf();
    const gate = gatehouseStanding("g", [0, 0], 50, 90, 30, 3);
    gate.draw(kit);
    expect(gate.erase).toHaveLength(3);
    expect(pointsOf(pen, brush).filter((p) => !within(gate.box, p))).toEqual([]);
    const tower = towerStanding("t", [0, 0], 50, 90, 8, 3);
    expect(gate.box.x1 - gate.box.x0).toBeGreaterThan(tower.box.x1 - tower.box.x0);
    expect(subpathsOf({ points: Float32Array.from(tower.erase[0]), starts: Uint32Array.from([0]), closed: true })).toHaveLength(1);
  });
});

describe("trees", () => {
  it("draws a far tree as one dotted speck and no wash", () => {
    // Bug: a crown too small to show drawn as a full glyph, ops for a green blur.
    const { kit, pen, brush } = kitOf();
    treeStanding("t", [0, 0], 10, 10, 1, 9, "speck").draw(kit);
    expect(pen.calls).toHaveLength(1);
    expect(pen.calls[0].stroke.dash).toBe("dots");
    expect(brush.washes).toHaveLength(0);
  });

  it("stands a tree by its foot, below its crown", () => {
    // Bug: trees sorted by their crown, so one behind a house drew over its roof.
    const tree = treeStanding("t", [0, 0], 10, 10, 6, 9, "whole");
    expect(tree.y).toBeGreaterThan(10 + 6);
  });
});
