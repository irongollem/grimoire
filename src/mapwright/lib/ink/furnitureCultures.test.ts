import { describe, expect, it } from "vitest";
import { fontsFor, FONTS } from "@/mapwright/lib/ink/fonts";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { accentOf } from "@/mapwright/lib/ink/furnitureStandins";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, fakeMeasurer, spyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import type { Box, Op, Rgb, TitleBlock } from "@/mapwright/lib/ink/types";
import { VINE_LEAF } from "@/mapwright/lib/ink/furnitureCultureFrames";
import { PEBBLES_PER_QUARTER } from "@/mapwright/lib/ink/furnitureCultureMarks";
import { CULTURES, HANDS, type Culture, type Hand, type Mood } from "@/mapwright/public/ink";

const SIZE = { width: 1600, height: 1131 };
const sheet = makeSheet({ cx: 0, cy: 0, width: 640 }, SIZE, 7);
const village: TitleBlock = { name: "Harmere", band: "village", souls: 600, dateLine: "as it stood in the year 961" };
const MADE = CULTURES.filter((c): c is Exclude<Culture, "human"> => c !== "human");
const DAY: Mood = { light: "day", season: "summer", water: "water" };
const NIGHT: Mood = { light: "night", season: "summer", water: "water" };

function drawn(hand: Hand, culture: Culture, mood: Mood = DAY, title = village, on = sheet, green: Rgb | null = null) {
  const spec = moodSpec(mood, HAND_SPECS[hand]);
  const fonts = fontsFor(hand, culture);
  const { boxes, plan } = proceduralFurniture.layout(on, title, "feet", fonts, fakeMeasurer);
  const sink = createOpList();
  proceduralFurniture.draw(sink, plan, spec.hand, spyPen(), spec.tones.rubric, green);
  const pins = createOpList();
  const pin = { id: "p", x: 0, y: 0, label: "The Rat", state: "linked" as const };
  const pinBoxes = proceduralFurniture.pins(pins, [{ pin, x: 500, y: 400 }], boxes, SIZE, fonts, fakeMeasurer, spec.tones);
  return { boxes, sink, pins, pinBoxes, spec };
}

/** FNV-1a over every number and string of the ops, boxes and all. */
function digest(value: unknown): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h = Math.imul(h ^ (n & 0xffff), 0x01000193);
    h = Math.imul(h ^ ((n >>> 16) & 0xffff), 0x01000193);
  };
  const walk = (v: unknown): void => {
    if (typeof v === "number") mix(Math.round(v * 1000));
    else if (typeof v === "string") for (let i = 0; i < v.length; i++) mix(v.charCodeAt(i));
    else if (typeof v === "boolean") mix(v ? 1 : 2);
    else if (v instanceof Float32Array || v instanceof Uint32Array) for (const n of v) mix(Math.round(n * 1000));
    else if (Array.isArray(v)) {
      mix(v.length);
      v.forEach(walk);
    } else if (v && typeof v === "object") {
      for (const key of Object.keys(v).sort()) {
        walk(key);
        walk((v as Record<string, unknown>)[key]);
      }
    }
  };
  walk(value);
  return (h >>> 0).toString(16);
}

const whole = (hand: Hand, culture: Culture, mood: Mood = DAY) => {
  const { sink, boxes, pins, pinBoxes } = drawn(hand, culture, mood);
  return digest([sink.layers, boxes, pins.layers, pinBoxes]);
};

/** Recorded from the furniture as it was before cultures existed (layout, draw and one pin, seed 7). */
const BEFORE_CULTURES: Record<string, string> = {
  "surveyor/day": "508bd80a",
  "surveyor/night": "2dc8c042",
  "quill/day": "336db32e",
  "quill/night": "7ac9e4f0",
  "monk/day": "5d7cdec1",
  "monk/night": "95684ea3",
};

function extent(op: Op): Box[] {
  const around = (x: number, y: number, rx: number, ry = rx) => ({ x0: x - rx, y0: y - ry, x1: x + rx, y1: y + ry });
  if (op.t === "glyph") {
    const half = (fakeMeasurer.width(op.text, op.font) * op.scale) / 2;
    return [around(op.x, op.y, half, (op.font.size * op.scale) / 2)];
  }
  if (op.t === "discs") {
    return Array.from({ length: op.xyr.length / 3 }, (_, i) => around(op.xyr[3 * i], op.xyr[3 * i + 1], op.xyr[3 * i + 2]));
  }
  if (op.t !== "fill" && op.t !== "stroke") throw new Error(`furniture emitted ${op.t}`);
  const pad = op.t === "stroke" ? op.width / 2 : 0;
  return Array.from({ length: op.shape.points.length / 2 }, (_, i) =>
    around(op.shape.points[2 * i], op.shape.points[2 * i + 1], pad),
  );
}

const inside = (a: Box, b: Box) => a.x0 >= b.x0 - 0.01 && a.y0 >= b.y0 - 0.01 && a.x1 <= b.x1 + 0.01 && a.y1 <= b.y1 + 0.01;
const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const same = (a: Rgb, b: Rgb) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const words = (ops: Op[]) => ops.flatMap((op) => (op.t === "glyph" ? [op.text] : [])).join("");

describe("the human furniture", () => {
  it.each(HANDS.flatMap((hand) => (["day", "night"] as const).map((light) => [hand, light] as const)))(
    "is drawn exactly as before cultures existed (%s, %s)",
    (hand, light) => {
      // Bug: a culture's frame, rose or lettering leaking into a recipe that never chose one: every old map redrawn.
      expect(whole(hand, "human", light === "day" ? DAY : NIGHT)).toBe(BEFORE_CULTURES[`${hand}/${light}`]);
    },
  );

  it("is the hand's own lettering, the very object", () => {
    // Bug: a copy of the set, which draws the same today and drifts the first time either changes.
    for (const hand of HANDS) expect(fontsFor(hand, "human")).toBe(FONTS[hand]);
  });
});

describe("a culture's furniture", () => {
  it.each(HANDS)("differs from the human's and from every other culture's (%s)", (hand) => {
    // Bug: a culture that falls back to the human art, or two cultures sharing one frame.
    const seen = new Map<string, Culture>();
    for (const culture of CULTURES) {
      const d = whole(hand, culture);
      expect(seen.get(d)).toBeUndefined();
      seen.set(d, culture);
    }
  });

  it.each(HANDS)("has its own lettering in every hand (%s)", (hand) => {
    // Bug: a culture that keeps the human title face, so only the frame changes.
    const titles = CULTURES.map((culture) => `${fontsFor(hand, culture).title.family} ${fontsFor(hand, culture).title.weight}`);
    expect(new Set(titles).size).toBe(CULTURES.length);
    for (const culture of CULTURES) expect(fontsFor(hand, culture).culture).toBe(culture);
  });

  it.each(MADE.flatMap((culture) => HANDS.map((hand) => [culture, hand] as const)))(
    "draws title, frame, compass and scale bar (%s, %s)",
    (culture, hand) => {
      // Bug: a part of the furniture a culture forgot to draw, so the sheet loses its compass or its bar.
      const { sink, boxes } = drawn(hand, culture);
      const ops = sink.layers.furniture;
      const text = words(ops);
      expect(text).toContain("N");
      // The title, the drop capital apart; print sets it in capitals.
      expect(text.toLowerCase()).toContain("armer");
      expect(text).toContain("feet");
      const [plate, scaleBox, compass, top, bottom, left, right] = boxes;
      const marks = ops.flatMap((op) => (op.t === "glyph" ? [] : extent(op)));
      const held = (box: Box) => marks.filter((mark) => inside(mark, box)).length;
      // Each part is more than the paper behind it: a rose is dozens of points, a bar and a border hundreds.
      expect(held(compass)).toBeGreaterThanOrEqual(20);
      expect(held(scaleBox)).toBeGreaterThanOrEqual(20);
      for (const strip of [top, bottom, left, right]) expect(held(strip)).toBeGreaterThanOrEqual(40);
      expect(held(plate)).toBeGreaterThanOrEqual(12);
    },
  );

  it.each(MADE.flatMap((culture) => HANDS.map((hand) => [culture, hand] as const)))(
    "keeps every mark inside the room it reserves (%s, %s)",
    (culture, hand) => {
      // Bug: a frame, rose or bar bigger than the boxes the lettering keeps clear, so a name is written over it.
      const long = { ...village, name: "Saint Aldhelm under the Long Hill", souls: 48210 };
      const { boxes, sink } = drawn(hand, culture, DAY, long);
      const loose = sink.layers.furniture.flatMap(extent).filter((mark) => !boxes.some((box) => inside(mark, box)));
      expect(loose).toEqual([]);
      for (const mark of sink.layers.furniture.flatMap(extent)) expect(inside(mark, { x0: 0, y0: 0, x1: SIZE.width, y1: SIZE.height })).toBe(true);
    },
  );

  it.each(MADE.flatMap((culture) => HANDS.map((hand) => [culture, hand] as const)))(
    "colours everything from the mood's own inks and paper, by day and by night (%s, %s)",
    (culture, hand) => {
      // Bug: a hard-coded dark ink on night's dark paper, or a green that is no mood's.
      for (const mood of [DAY, NIGHT]) {
        const { sink, spec } = drawn(hand, culture, mood);
        const allowed = [spec.hand.ink, spec.hand.paperRgb, spec.tones.rubric, accentOf(spec.hand, spec.tones.rubric)];
        const colours = sink.layers.furniture.flatMap((op) => ("rgb" in op ? [op.rgb] : []));
        expect(colours.length).toBeGreaterThan(10);
        expect(colours.filter((c) => !allowed.some((a) => same(a, c)))).toEqual([]);
        if (mood === NIGHT) {
          // Ink is the pale one on the dark paper: every mark that is not the paper's own is lighter than it.
          for (const c of colours) if (!same(c, spec.hand.paperRgb)) expect(luminance(c)).toBeGreaterThan(luminance(spec.hand.paperRgb));
        }
      }
    },
  );

  it("is the same on a second drawing, and the runes of a border follow the sheet's seed", () => {
    // Bug: a counter or a random in the frame making a redraw differ, or a seed that no mark reads.
    for (const culture of MADE) expect(whole("quill", culture)).toBe(whole("quill", culture));
    const other = makeSheet({ cx: 0, cy: 0, width: 640 }, SIZE, 8);
    const a = digest(drawn("surveyor", "dwarven").sink.layers.furniture);
    const b = digest(drawn("surveyor", "dwarven", DAY, village, other).sink.layers.furniture);
    expect(a).not.toBe(b);
  });

  it("is ruled by the surveyor and wavers under the quill", () => {
    // Bug: a quill frame drawn with a ruler, or a surveyor's that trembles.
    for (const culture of MADE) {
      const points = (hand: Hand) => {
        const ops = drawn(hand, culture).sink.layers.furniture;
        return ops.reduce((sum, op) => sum + (op.t === "stroke" ? op.shape.points.length : 0), 0);
      };
      expect(points("quill")).toBeGreaterThan(points("surveyor"));
    }
  });

  it("draws the plates of pins in the culture's outline", () => {
    // Bug: a pin's name plate that stays a plain rectangle in every culture (the same lettering, only the outline differs).
    for (const culture of MADE) {
      const fonts = fontsFor("quill", culture);
      const pin = { id: "p", x: 0, y: 0, label: "The Rat", state: "free" as const };
      const plates = (set: typeof fonts) => {
        const sink = createOpList();
        proceduralFurniture.pins(sink, [{ pin, x: 500, y: 400 }], [], SIZE, set, fakeMeasurer);
        return digest(sink.layers.overlay);
      };
      expect(plates(fonts)).not.toBe(plates({ ...fonts, culture: "human" }));
    }
  });

  it("leaves off the bar where no round distance fits, and still draws the rest", () => {
    // Bug: a culture's bar drawn at a length that does not exist, or a missing bar that stops the frame.
    const tiny = makeSheet({ cx: 0, cy: 0, width: 1.2 }, SIZE, 7);
    for (const culture of MADE) {
      const { sink } = drawn("quill", culture, DAY, village, tiny);
      expect(words(sink.layers.furniture)).not.toContain("feet");
      expect(sink.layers.furniture.length).toBeGreaterThan(10);
    }
  });
});

/** Twice the area of the leaf the vine had before it was redrawn as a vine (length 6.4, width 1.4: about 12 square units). */
const OLD_LEAF_AREA = 12;
const area = (points: ArrayLike<number>, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) {
    const j = i + 1 < to ? i + 1 : from;
    sum += points[2 * i] * points[2 * j + 1] - points[2 * j] * points[2 * i + 1];
  }
  return Math.abs(sum) / 2;
};

describe("the elven vine", () => {
  it.each(HANDS)("has leaves at least twice the size of the old ones, each tapering to a point (%s)", (hand) => {
    // Bug: a vine of tiny leaves that reads as a braid at phone size.
    const top = { x0: 0, y0: 0, x1: SIZE.width, y1: 20 };
    const fills = drawn(hand, "elven").sink.layers.furniture.filter((op) => op.t === "fill" && inside(extent(op)[0], top));
    const leaves = fills.flatMap((op) => {
      if (op.t !== "fill") return [];
      const { points, starts } = op.shape;
      return Array.from(starts, (from, k) => ({ n: (k + 1 < starts.length ? starts[k + 1] : points.length / 2) - from, from })).map(({ n, from }) => area(points, from, from + n));
    });
    expect(leaves.length).toBeGreaterThan(10);
    for (const a of leaves) expect(a).toBeGreaterThanOrEqual(OLD_LEAF_AREA * 2);
    expect(VINE_LEAF.length / VINE_LEAF.width).toBeGreaterThan(3);
  });
});

describe("a culture's frame on a small screen", () => {
  it.each(MADE.flatMap((culture) => HANDS.map((hand) => [culture, hand] as const)))(
    "is a band over twice as deep as the human double rule, with a tint filled across it (%s, %s)",
    (culture, hand) => {
      // Bug: a frame drawn as thin as the human border, which a map shrunk to a phone's width loses altogether.
      const depth = (c: Culture) => {
        const top = drawn(hand, c).boxes[3];
        const marks = drawn(hand, c).sink.layers.furniture.flatMap(extent).filter((m) => inside(m, top) && m.x0 > 100 && m.x1 < SIZE.width - 100);
        return Math.max(...marks.map((m) => m.y1)) - Math.min(...marks.map((m) => m.y0));
      };
      expect(depth(culture)).toBeGreaterThanOrEqual(2 * depth("human") - 4);
      // A fill spans the band's whole length along the sheet's top: the stone, leaf tint or hedge.
      const wide = drawn(hand, culture).sink.layers.furniture.some(
        (op) => op.t === "fill" && Math.max(...extent(op).map((m) => m.x1)) - Math.min(...extent(op).map((m) => m.x0)) > SIZE.width * 0.8,
      );
      expect(wide).toBe(true);
    },
  );
});

describe("the halfling scale bar and hedge", () => {
  it.each(HANDS)("has a dozen pebbles, not a string of beads (%s)", (hand) => {
    // Bug: a pebble for every few units of the bar, forty on a long one, so it reads as a necklace.
    const { sink, boxes } = drawn(hand, "halfling");
    const box = boxes[1];
    const dark = sink.layers.furniture.flatMap((op) => (op.t === "discs" && same(op.rgb, HAND_SPECS[hand].ink) && inside(extent(op)[0], box) ? [op.xyr.length / 3] : []));
    const count = dark.reduce((a, b) => a + b, 0);
    expect(PEBBLES_PER_QUARTER * 4).toBeGreaterThanOrEqual(12);
    expect(count).toBeGreaterThanOrEqual(12);
    expect(count).toBeLessThanOrEqual(16);
  });

  const GREEN: Rgb = [120, 160, 80];
  it.each(HANDS)("is green where the paint has colour and not where it is ink only (%s)", (hand) => {
    // Bug: a hedge that stays ink-brown on a coloured map, or one that brings a green onto an ink-only sheet.
    const greens = (green: Rgb | null) =>
      drawn(hand, "halfling", DAY, village, sheet, green).sink.layers.furniture.filter((op) => "rgb" in op && same(op.rgb, GREEN));
    expect(greens(null)).toEqual([]);
    const ops = greens(GREEN);
    expect(ops.length).toBeGreaterThan(0);
    for (const op of ops) expect(op.t).toBe("fill");
    // The ink of the hedge still lies over it, so it reads as a hedge and not a coloured block.
    expect(drawn(hand, "halfling", DAY, village, sheet, GREEN).sink.layers.wash).toEqual([]);
  });

  it("leaves the human and the other cultures without a wash even when the paint has colour", () => {
    // Bug: every culture's frame washed green, or the human sheet changed by the paint.
    for (const culture of CULTURES.filter((c) => c !== "halfling")) {
      const ops = drawn("quill", culture, DAY, village, sheet, GREEN).sink.layers.furniture;
      expect(ops.filter((op) => "rgb" in op && same(op.rgb, GREEN))).toEqual([]);
    }
  });
});
