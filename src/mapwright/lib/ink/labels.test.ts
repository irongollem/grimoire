import { describe, expect, it } from "vitest";
import { overlaps } from "@/mapwright/lib/ink/collide";
import { FONTS } from "@/mapwright/lib/ink/fonts";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { PIGMENTS, WATER_INK } from "@/mapwright/lib/ink/palette";
import type { Tones } from "@/mapwright/lib/ink/labels";
import { HALO_WIDTH, SHEET_INSET_UNITS, labelAvoid, labelCandidates, labelOps, placeLabels, streetRules, wardRules } from "@/mapwright/lib/ink/labels";
import { createOpList, fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { letter } from "@/mapwright/lib/ink/textPath";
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

  it("drops a name with no letters, of every kind, and still places the rest", () => {
    // Bug: a street named "" laid zero glyphs and placeLabels threw reading the middle glyph of none.
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const candidates = labelCandidates(testTown(), 1, sheet, FONTS.surveyor);
    const kinds = new Set(candidates.map((c) => c.kind));
    expect([...kinds].sort()).toEqual(["district", "landmark", "square", "street", "water"]);
    const blank = (c: (typeof candidates)[number], i: number) => ({ ...c, text: i % 2 === 0 ? "" : "   " });
    const blanked = candidates.map((c, i) => (c.kind === "landmark" ? c : blank(c, i)));
    const avoid = labelAvoid(testTown(), 1, sheet);
    const hand = HAND_SPECS.surveyor;
    const { placed, dropped } = placeLabels(blanked, [], sheet, fakeMeasurer, hand, avoid);
    const named = candidates.filter((c) => c.kind === "landmark").map((c) => c.id);
    expect(dropped).toEqual(expect.arrayContaining(candidates.filter((c) => c.kind !== "landmark").map((c) => c.id)));
    expect(placed.map((l) => l.id).sort()).toEqual(placed.map((l) => l.id).filter((id) => named.includes(id)).sort());
    expect(placed.length).toBeGreaterThan(0);
  });

  it("offers no candidate for a label whose text is blank", () => {
    // Bug: a blank street name offered to be placed at all.
    const points: Point[] = [[-100, 40], [100, 40]];
    for (const text of ["", "  "]) {
      const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
      expect(labelCandidates(wayOf(points, 3, text), 1, sheet, FONTS.surveyor)).toEqual([]);
    }
    expect(place(wayOf(points, 3, "")).placed).toEqual([]);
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

  it("keeps a small landing's name beside it, though the docks reserve a harbour's ground", () => {
    // Bug: a village's "The Landing" lettered sixty metres off, naming empty field.
    const town = bare([landmark("l", [0, 0], 60, "Landing")]);
    const jetty = { role: "jetty", ring: [[-2, -8], [2, -8], [2, 8], [-2, 8]] as Point[], ridge: [[0, -8], [0, 8]] as [Point, Point], born: 0 };
    town.landmarks[0] = { ...town.landmarks[0], kind: "docks", radius: 60, stages: [{ born: 0, form: "landing", parts: [jetty] }] };
    const { placed, sheet } = place(town);
    const [box] = placed[0].boxes;
    expect(Math.abs((box.y0 + box.y1) / 2 - sheet.y(0))).toBeLessThan(sheet.len(30));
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


/** One way holding one road of this class (0 trail, 1 lane, 2 street, 3 avenue) over `points`, in metres. */
function wayOf(points: Point[], top: number, text: string): TownModel {
  const at = points.map(() => 0);
  const never = points.map(() => NEVER);
  const reach = (c: number) => (c <= top ? at : never);
  const since: Road["since"] = [reach(0), reach(1), reach(2), reach(3)];
  const road: Road = { id: "r", way: "w", kind: "street", points, since };
  return { ...bare([street(points, text)]), roads: [road] };
}

/** `count` points along the parabola y = 40 + a x^2 across the sheet, in metres. */
function arc(a: number, count = 25): Point[] {
  return Array.from({ length: count }, (_, i): Point => {
    const x = -190 + (380 * i) / (count - 1);
    return [x, 40 + a * x * x];
  });
}

const turn = (a: { cos: number; sin: number }, b: { cos: number; sin: number }) => a.cos * b.cos + a.sin * b.sin;

function distanceToPath(x: number, y: number, path: Point[], sheet: { x(m: number): number; y(m: number): number }) {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = [sheet.x(path[i - 1][0]), sheet.y(path[i - 1][1])];
    const [bx, by] = [sheet.x(path[i][0]), sheet.y(path[i][1])];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

describe("naming big streets along their curve", () => {
  const road = arc(0.0016);

  it("letters an avenue's name along the road, in the road, turned with it and opened out along the stretch", () => {
    // Bug: a long avenue's name set level or beside its road, small and bunched, reading as a stray label.
    const { placed, sheet } = place(wayOf(road, 3, "Tanner Avenue"));
    expect(placed).toHaveLength(1);
    const { glyphs, font } = placed[0];
    let last = glyphs[0];
    for (const glyph of glyphs) {
      expect(distanceToPath(glyph.x, glyph.y, road, sheet)).toBeLessThan(0.15 * font.size);
      expect(turn(glyph, last)).toBeGreaterThan(0.97);
      last = glyph;
    }
    expect(glyphs.some((g) => Math.abs(g.sin) > 0.05)).toBe(true);
    const plain = letter("Tanner Avenue", font, fakeMeasurer).width;
    const span = Math.hypot(glyphs[glyphs.length - 1].x - glyphs[0].x, glyphs[glyphs.length - 1].y - glyphs[0].y);
    expect(span).toBeGreaterThan(1.25 * plain);
  });

  it("never squeezes the letters: neighbours stay at least their own advances apart", () => {
    // Bug: a curve's name fitted by crowding the letters together along the bend.
    // A road only just longer than its name, so nothing is opened out and every advance is the font's own.
    const short = Array.from({ length: 9 }, (_, i): Point => [-24 + 6 * i, 40 + 0.004 * (-24 + 6 * i) ** 2]);
    const { placed } = place(wayOf(short, 3, "Tanner Avenue"));
    expect(placed).toHaveLength(1);
    const font = placed[0].font;
    const advances = letter("Tanner Avenue", font, fakeMeasurer).advances;
    const glyphs = placed[0].glyphs;
    const at = (i: number) => glyphs[i];
    // The space between "Tanner" and "Avenue" is a glyph in the lettering and not in the placed list.
    const gap = advances.length - glyphs.length;
    expect(gap).toBe(1);
    for (let i = 1; i < 6; i++) {
      const d = Math.hypot(at(i).x - at(i - 1).x, at(i).y - at(i - 1).y);
      expect(d).toBeGreaterThanOrEqual(0.98 * ((advances[i] + advances[i - 1]) / 2));
    }
  });

  it("drops a name over a hairpin that a straight road of the same length takes", () => {
    // Bug: a name folded round a tight bend, its letters fanned at the turn.
    const hairpin: Point[] = [[-20, 40], [0, 40], [0, 50], [-20, 50]];
    const straightWay: Point[] = [[-25, 40], [25, 40]];
    expect(place(wayOf(straightWay, 3, "Tanner Avenue")).placed).toHaveLength(1);
    expect(place(wayOf(hairpin, 3, "Tanner Avenue")).dropped).toEqual(["street:w"]);
    // A corner short of a hairpin is no turn for the upright rule, only for the neighbouring letters' bound.
    const elbow: Point[] = [[-20, 40], [0, 40], [0, 60]];
    const flat: Point[] = [[-20, 40], [20, 40]];
    expect(place(wayOf(flat, 3, "Tanner Avenue")).placed).toHaveLength(1);
    expect(place(wayOf(elbow, 3, "Tanner Avenue")).dropped).toEqual(["street:w"]);
  });

  it("never turns two neighbouring letters more than 14 degrees, however the road curves", () => {
    // Bug: a bound that held for the straight cases and let a smooth tight curve through.
    for (const a of [0.0008, 0.002, 0.006, 0.012]) {
      for (const label of place(wayOf(arc(a), 3, "Tanner Avenue")).placed) {
        for (let i = 1; i < label.glyphs.length; i++) {
          expect(turn(label.glyphs[i], label.glyphs[i - 1])).toBeGreaterThanOrEqual(Math.cos((14 * Math.PI) / 180) - 1e-9);
        }
      }
    }
  });

  it("takes the least bent stretch, not the middle, when the middle bends", () => {
    // Bug: the name set where the road turns, every letter a little askew, with straight road to spare.
    const bend: Point[] = [[-150, 40], [-10, 40]];
    for (let i = 1; i <= 8; i++) {
      const angle = (i * Math.PI) / 16;
      bend.push([-10 + 17 * Math.sin(angle), 57 - 17 * Math.cos(angle)]);
    }
    bend.push([7, 200]);
    const { placed } = place(wayOf(bend, 3, "Tanner Avenue"));
    expect(placed).toHaveLength(1);
    for (const glyph of placed[0].glyphs) expect(Math.abs(glyph.cos * placed[0].glyphs[0].sin - glyph.sin * placed[0].glyphs[0].cos)).toBeLessThan(0.01);
  });

  it("sits a name in a road wide enough for it and beside one that is not", () => {
    // Bug: a name drawn over a road too narrow for its capitals, or a wide road with its name off to the side.
    const wide = place(wayOf(arc(0.0016), 3, "Tanner Avenue"));
    const inRoad = wide.placed[0].glyphs.map((g) => distanceToPath(g.x, g.y, arc(0.0016), wide.sheet));
    expect(Math.max(...inRoad)).toBeLessThan(2);
    const far: View = { ...TEST_VIEW, width: 1100 };
    const narrow = place(wayOf(arc(0.0016), 2, "Tanner Street"), 1, "surveyor", [], far);
    expect(narrow.placed).toHaveLength(1);
    const half = narrow.sheet.len(5.6) / 2;
    const beside = narrow.placed[0].glyphs.map((g) => distanceToPath(g.x, g.y, arc(0.0016), narrow.sheet));
    expect(Math.min(...beside)).toBeGreaterThan(half);
  });

  it("is the same every time, and the same names for every hand", () => {
    // Bug: a scan of windows ordered by a map's iteration, so a redraw moves a name.
    const town = wayOf(road, 3, "Tanner Avenue");
    expect(place(town, 1, "quill").placed).toEqual(place(town, 1, "quill").placed);
    for (const hand of ["surveyor", "quill", "monk"] as const) expect(place(town, 1, hand).placed.map((l) => l.id)).toEqual(["street:w"]);
  });

  it("keeps a lane's name straight, and drops it where the lane bends away under it", () => {
    // Bug: a lane's name bent along a winding way, a worse read than the lane it names.
    const lane = place(wayOf(arc(0.0016), 1, "Tanner Lane"));
    expect(lane.placed).toHaveLength(1);
    const [first] = lane.placed[0].glyphs;
    for (const glyph of lane.placed[0].glyphs) expect(turn(glyph, first)).toBeCloseTo(1, 6);
    expect(lane.dropped).toEqual([]);
    const zig: Point[] = Array.from({ length: 13 }, (_, i): Point => [-60 + 10 * i, 40 + (i % 2) * 16]);
    expect(place(wayOf(zig, 1, "Tanner Lane")).dropped).toEqual(["street:w"]);
  });

  it("falls back to plain spacing when the tracked-out name has no room but the plain one has", () => {
    // Bug: a long avenue's name dropped for want of a spot for its opened-out form, when its plain form fits.
    const straightWay: Point[] = [[-100, 40], [100, 40]];
    const town = wayOf(straightWay, 3, "Tanner Avenue");
    const free = place(town);
    expect(free.placed).toHaveLength(1);
    const font = free.placed[0].font;
    const plain = letter("Tanner Avenue", font, fakeMeasurer).width;
    // The tracked-out name spans most of the stretch; with both flanks walled off only the plain one fits between.
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const [mid, y] = [sheet.x(0), sheet.y(40)];
    const room = plain / 2 + 6;
    const walls: Box[] = [
      { x0: mid - 4 * plain, y0: y - 80, x1: mid - room, y1: y + 80 },
      { x0: mid + room, y0: y - 80, x1: mid + 4 * plain, y1: y + 80 },
    ];
    const { placed, dropped } = place(town, 1, "surveyor", walls);
    expect(dropped).toEqual([]);
    expect(placed).toHaveLength(1);
    const glyphs = placed[0].glyphs;
    const span = Math.hypot(glyphs[glyphs.length - 1].x - glyphs[0].x, glyphs[glyphs.length - 1].y - glyphs[0].y);
    expect(span).toBeLessThan(1.05 * plain);
  });

  it("gives the names of water and landmarks the tones it is handed, and today's by default", () => {
    // Bug: a night sheet's river still lettered in daylight blue.
    const town = testTown();
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const run = (tones?: Tones) =>
      placeLabels(labelCandidates(town, 1, sheet, FONTS.surveyor), [], sheet, fakeMeasurer, HAND_SPECS.surveyor, labelAvoid(town, 1, sheet), tones).placed;
    const colour = (placed: PlacedLabel[], id: string) => placed.find((l) => l.id === id)?.rgb;
    const given = run({ water: [4, 5, 6], rubric: [1, 2, 3] });
    expect(colour(given, "water:river1")).toEqual([4, 5, 6]);
    expect(colour(given, "landmark:temple1")).toEqual([1, 2, 3]);
    const today = run();
    expect(colour(today, "water:river1")).toEqual(WATER_INK);
    expect(colour(today, "landmark:temple1")).toEqual(PIGMENTS.rubric);
  });

  it("beds a street name at city scale narrowly, and not at all below it", () => {
    // Bug: roofs beside a city's road name eating its letters; or white blobs under every street name.
    const placed = place(wayOf(road, 3, "Tanner Avenue")).placed;
    const beds = (city: number) => {
      const sink = createOpList();
      labelOps(placed, sink, [250, 240, 220], city);
      return sink.layers.letters.filter((op) => op.t === "glyph" && op.halo !== undefined);
    };
    expect(beds(0)).toHaveLength(0);
    const widest = Math.max(...beds(1).map((op) => (op.t === "glyph" ? (op.halo ?? 0) : 0)));
    expect(widest).toBeGreaterThan(0);
    expect(widest).toBeLessThan(8);
  });
});

describe("the steps of a town's names on a painting", () => {
  it("patches the four most important landmarks, never a district, and marks street names small", () => {
    // Bugs: every landmark patched again; the long slanted district names patched; streets not left off.
    const spots: Point[] = [[-150, -80], [0, -80], [150, -80], [-150, 40], [0, 40]];
    const town = bare([
      ...spots.map((at, i) => landmark(`l${i}`, at, 60 - i, `Hall ${i}`)),
      district([120, 90], null),
      street([[-180, -30], [180, -30]], "Long Lane"),
    ]);
    const { placed } = place({ ...town, roads: wayOf([[-180, -30], [180, -30]], 2, "Long Lane").roads });
    expect(placed.filter((l) => l.patched).map((l) => l.text).sort()).toEqual(["Hall 0", "Hall 1", "Hall 2", "Hall 3"]);
    expect(placed.filter((l) => l.small).map((l) => l.text)).toEqual(["Long Lane"]);
  });
});
