import { describe, expect, it } from "vitest";
import { overlaps } from "@/mapwright/lib/ink/collide";
import { FONTS } from "@/mapwright/lib/ink/fonts";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { HALO_WIDTH, SHEET_INSET_UNITS, labelAvoid, labelCandidates, labelOps, placeLabels, streetRules, wardRules } from "@/mapwright/lib/ink/labels";
import { createOpList, fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { Box, PlacedLabel } from "@/mapwright/lib/ink/types";
import type { Hand } from "@/mapwright/public/ink";
import { NEVER } from "@/mapwright/public/town";
import type { Label, Road, TownModel } from "@/mapwright/public/town";
import type { Point, View } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

function place(town: TownModel, t = 1, hand: Hand = "surveyor", obstacles: Box[] = [], view: View = TEST_VIEW) {
  const sheet = makeSheet(view, SIZE, TEST_SEED);
  const candidates = labelCandidates(town, t, sheet, FONTS[hand]);
  const avoid = labelAvoid(town, t, sheet);
  return { sheet, ...placeLabels(candidates, obstacles, sheet, fakeMeasurer, HAND_SPECS[hand], avoid) };
}

/** A town holding only these labels, each landmark name with a small landmark of its own to name. */
function bare(labels: Label[]): TownModel {
  const landmarks = labels.flatMap(({ kind, ref, at }) =>
    kind === "landmark" && at
      ? [{ id: ref, kind: "hall" as const, at, angle: 0, radius: 5, pin: null, stages: [] }]
      : [],
  );
  return { ...testTown(), roads: [], walls: [], landmarks, squares: [], water: [], labels };
}

function landmark(id: string, at: Point, priority = 60, text = "The Old Guildhall"): Label {
  return { id, kind: "landmark", priority, ref: id, span: null, at, along: null, texts: [{ born: 0, text }] };
}

function street(points: Point[], text: string): Label {
  const texts = [{ born: 0, text }];
  return { id: "street:w", kind: "street", priority: 40, ref: "w", span: null, at: null, along: points, texts };
}

function district(at: Point, span: Label["span"], text = "Tanners"): Label {
  const texts = [{ born: 0, text }];
  return { id: "district:x", kind: "district", priority: 30, ref: "w3", span, at, along: null, texts };
}

const touches = (a: PlacedLabel, boxes: Box[]) => a.boxes.some((box) => boxes.some((other) => overlaps(box, other)));

describe("placing labels", () => {
  it("never lets two labels, a kept-clear box or the margin be written over", () => {
    // Bug: stacked names in a crowded middle, or a name under a pin or the cartouche.
    const crowd = Array.from({ length: 40 }, (_, i) =>
      landmark(`l${i}`, [(i % 8) * 14 - 50, Math.floor(i / 8) * 8 - 16]),
    );
    crowd.push(landmark("edge", [-209, 0]));
    const pin = { x0: 760, y0: 540, x1: 840, y1: 600 };
    const { placed, dropped } = place(bare(crowd), 1, "surveyor", [pin]);
    expect(placed.length).toBeGreaterThan(5);
    expect(placed.length + dropped.length).toBe(41);
    for (const label of placed) {
      expect(touches(label, [pin])).toBe(false);
      for (const other of placed) if (other !== label) expect(touches(label, other.boxes)).toBe(false);
      for (const box of label.boxes) {
        expect(box.x0).toBeGreaterThanOrEqual(SHEET_INSET_UNITS);
        expect(box.x1).toBeLessThanOrEqual(SIZE.width - SHEET_INSET_UNITS);
      }
    }
  });

  it("gives the higher priority, then the lower id, the good spot, whatever the input order", () => {
    // Bug: a redraw moves names because the model listed them another way round.
    const labels = [landmark("b", [0, 0]), landmark("c", [0, 0], 90), landmark("a", [0, 0])];
    const forward = place(bare(labels)).placed;
    expect(forward.map((l) => l.id)).toEqual(["c", "a", "b"]);
    expect(place(bare([...labels].reverse())).placed).toEqual(forward);
  });

  it("names a street only where it stands at the moment drawn", () => {
    // Bug: a street name floating over fields the street has not reached.
    const points: Point[] = [[-190, 40], [-100, 40], [0, 40], [100, 40], [190, 40]];
    const since = [NEVER, 0.1, 0.1, 0.8, 0.8];
    const never = since.map(() => NEVER);
    const road: Road = { id: "r", way: "w", kind: "street", points, since: [since, since, never, never] };
    const town = { ...bare([street(points, "Tanner Lane")]), roads: [road] };
    const { placed, sheet } = place(town, 0.5);
    expect(placed).toHaveLength(1);
    for (const glyph of placed[0].glyphs) {
      expect(glyph.x).toBeGreaterThan(sheet.x(-100));
      expect(glyph.x).toBeLessThan(sheet.x(0));
    }
    expect(place(town, 0.05).placed).toEqual([]);
  });

  it("moves off a wall when a free spot exists", () => {
    // Bug: a district name struck through by one of several wall rings.
    const runs: Point[][] = [[[-150, 40], [150, 40]]];
    const wall = { id: "w3", born: 0, ring: 3, kind: "stone" as const, runs, gates: [], towers: [] };
    const town = { ...bare([district([0, 40], null)]), walls: [wall] };
    const { placed, sheet } = place(town);
    expect(placed).toHaveLength(1);
    const y = sheet.y(40);
    expect(placed[0].boxes.every((box) => box.y1 < y || box.y0 > y)).toBe(true);
  });

  it("offers the same names at the same places to every hand", () => {
    // Bug: a hand that changes what is on the map, not just how it is drawn.
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const of = (hand: Hand) =>
      labelCandidates(testTown(), 1, sheet, FONTS[hand]).map(({ id, text, anchor }) => ({ id, text, anchor }));
    const ids = of("surveyor").map((c) => c.id);
    expect(ids).toEqual(
      expect.arrayContaining(["water:river1", "street:high", "landmark:temple1", "square:sq1", "district:w1"]),
    );
    expect(ids).not.toContain("town");
    expect(of("quill")).toEqual(of("surveyor"));
    expect(of("monk")).toEqual(of("surveyor"));
  });

  it("keeps a written hand's letters as they were when the view moves", () => {
    // Bug: letters that tremble anew on every pan.
    const town = bare([landmark("l", [0, 0])]);
    const turns = (view: View) =>
      place(town, 1, "quill", [], view).placed[0].glyphs.map((g) => [g.cos, g.sin, g.scale]);
    expect(turns({ ...TEST_VIEW, cx: 20 })).toEqual(turns(TEST_VIEW));
    expect(turns(TEST_VIEW).some(([, sin]) => sin !== 0)).toBe(true);
  });

  it("reports a street too short for its name", () => {
    // Bug: a name run past the end of a stub of road, or lost with nobody told.
    const points: Point[] = [[0, 40], [6, 40]];
    const never = [NEVER, NEVER];
    const road: Road = { id: "r", way: "w", kind: "street", points, since: [[0, 0], [0, 0], [0, 0], never] };
    expect(place({ ...bare([street(points, "Tanner Street")]), roads: [road] }).dropped).toEqual(["street:w"]);
  });

  it("spaces a district's capitals along its span, tilted with it and no wider than it", () => {
    // Bug: a belt's name set level and bunched at one point, or flung past the belt's ends.
    const span: [Point, Point] = [[-20, -10], [20, 10]];
    const { placed, sheet } = place(bare([district([0, 0], span)]));
    const { glyphs } = placed[0];
    const [first, last] = [glyphs[0], glyphs[glyphs.length - 1]];
    expect(first.cos).toBeCloseTo(2 / Math.sqrt(5));
    const level = place(bare([district([0, 0], null)])).placed[0].glyphs;
    // The spread is capped in ems per gap (SPREAD_MAX), not stretched to the span: a name pushed apart to fill a
    // long belt reads as loose letters. So the bound is on the space added between letters, not on the whole.
    const added = Math.hypot(last.x - first.x, last.y - first.y) - (level[level.length - 1].x - level[0].x);
    const perGap = added / (glyphs.length - 1) / placed[0].font.size;
    expect(perGap).toBeGreaterThan(0.1);
    expect(perGap).toBeLessThan(0.25);
    expect(first.x).toBeGreaterThan(sheet.x(-20));
    expect(last.x).toBeLessThan(sheet.x(20));
  });

  it("clears the landmark a name refers to, wherever the label's own point is", () => {
    // Bug: the feature found by coordinates, so a nudged label sits on top of its own building.
    const town = bare([landmark("l", [0, 0])]);
    town.landmarks[0] = { ...town.landmarks[0], at: [1, 1], radius: 30 };
    const { placed, sheet } = place(town);
    expect(placed[0].boxes.every((box) => box.y0 > sheet.y(20))).toBe(true);
  });

  it("lifts the linework under each letter and beds a landmark's name on paper before writing it", () => {
    // Bug: a name over roofs with only the ink lifted, unreadable; or its paper laid over its own letters.
    const sink = createOpList();
    labelOps(place(bare([landmark("l", [0, 0], 60, "Mill")])).placed, sink, [250, 240, 220]);
    expect(sink.layers.ink).toHaveLength(4);
    for (const op of sink.layers.ink) expect(op).toMatchObject({ t: "glyph", erase: true, halo: HALO_WIDTH });
    const letters = sink.layers.letters;
    expect(letters).toHaveLength(12);
    for (const op of letters.slice(0, 8)) expect(op).toMatchObject({ rgb: [250, 240, 220] });
    for (const op of letters.slice(8)) expect(op).not.toHaveProperty("halo");
  });

  it("names only a spaced handful of a city's main streets", () => {
    // Bug: every track and lane of a city lettered, the map buried under its own street names.
    const view: View = { ...TEST_VIEW, width: 3200 };
    const roads: Road[] = [];
    const labels: Label[] = [];
    for (let i = 0; i < 30; i++) {
      const points: Point[] = [[-900, i * 50 - 750], [900, i * 50 - 750]];
      const main = i % 2 === 0;
      const at = [0, 0];
      const never = [NEVER, NEVER];
      roads.push({ id: `r${i}`, way: `w${i}`, kind: "street", points, since: [at, at, main ? at : never, never] });
      labels.push({ ...street(points, `Name ${i}`), id: `street:w${i}`, ref: `w${i}` });
    }
    const { placed, sheet } = place({ ...bare(labels), roads }, 1, "surveyor", [], view);
    expect(sheet.k).toBeLessThan(0.8);
    expect(placed.length).toBeGreaterThan(2);
    expect(placed.length).toBeLessThanOrEqual(streetRules(sheet.k).most);
    for (const label of placed) expect(Number(label.text.split(" ")[1]) % 2).toBe(0);
  });
  it("names a ward once, and a city only a spread handful of wards", () => {
    // Bug: a city's roofs lettered with a dozen ward names, one of them twice, crowding each other unreadable.
    const view: View = { ...TEST_VIEW, width: 3200 };
    const wards = Array.from({ length: 12 }, (_, i) => ({
      ...district([(i % 4) * 500 - 750, Math.floor(i / 4) * 500 - 500], null, i === 11 ? "Ward 0" : `Ward ${i}`),
      id: `district:w${i}`,
      ref: `w${i}`,
    }));
    const { placed, sheet } = place(bare(wards), 1, "surveyor", [], view);
    const rules = wardRules(sheet.k);
    expect(rules.most).toBeLessThan(12);
    expect(placed.length).toBeGreaterThan(1);
    expect(placed.length).toBeLessThanOrEqual(rules.most);
    expect(new Set(placed.map((l) => l.text)).size).toBe(placed.length);
    for (const a of placed) {
      for (const b of placed) {
        if (a === b) continue;
        const [ma, mb] = [a.glyphs[a.glyphs.length >> 1], b.glyphs[b.glyphs.length >> 1]];
        expect(Math.hypot(ma.x - mb.x, ma.y - mb.y)).toBeGreaterThanOrEqual(rules.gap);
      }
    }
  });

  it("beds a ward's name deeper on paper the further the city is seen from", () => {
    // Bug: city-scale ward names given the same thin bed as a town's, lost among roofs.
    const placed = place(bare([district([0, 0], null)])).placed;
    const beds = (city: number) => {
      const sink = createOpList();
      labelOps(placed, sink, [250, 240, 220], city);
      return sink.layers.letters.filter((op) => op.t === "glyph" && op.halo !== undefined);
    };
    const [town, city] = [beds(0), beds(1)];
    expect(city.length).toBeGreaterThan(town.length);
    const widest = (ops: typeof town) => Math.max(...ops.map((op) => (op.t === "glyph" ? (op.halo ?? 0) : 0)));
    expect(widest(city)).toBeGreaterThan(widest(town));
  });
});
