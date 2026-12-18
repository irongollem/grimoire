import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { describe, expect, it } from "vitest";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { inkGround } from "@/mapwright/lib/ink/inkGround";
import { createOpList, spyPen, type PenCall, type SpyPen } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { createPen } from "@/mapwright/lib/ink/pen";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { DrawInput, Op, Pen } from "@/mapwright/lib/ink/types";
import { townAt } from "@/mapwright/lib/town/view";
import type { TownModel } from "@/mapwright/public/town";
import type { Hand, Paint } from "@/mapwright/public/ink";
import type { View } from "@/mapwright/public/types";

const SIZE = { width: 1600, height: 1131 };

interface Options {
  hand?: Hand;
  paint?: Paint;
  t?: number;
  model?: TownModel;
  view?: View;
  pen?: Pen;
  draft?: boolean;
}

function drawn(options: Options = {}) {
  const { hand = "surveyor", paint = "watercolour", t = 1, view = TEST_VIEW } = options;
  const spec = HAND_SPECS[hand];
  const sheet = makeSheet(view, SIZE, TEST_SEED);
  const base: DrawInput = {
    town: townAt(options.model ?? testTown(), t),
    t,
    sheet,
    hand: spec,
    mood: moodSpec(DEFAULT_MOOD, spec), culture: "human", decline: "none",
    pen: options.pen ?? createPen(spec, sheet),
    brush: createBrush(PAINT_SPECS[paint], moodSpec(DEFAULT_MOOD, spec), sheet),
    furniture: proceduralFurniture,
  };
  const input = options.draft ? Object.assign({}, base, { quality: "draft" }) : base;
  const list = createOpList();
  inkGround(input, list);
  return { list, sheet, spec };
}

/** A spy pen that also notes how many ink ops were already down when each flush came. */
function watched(): { pen: SpyPen; inkAtFlush: number[]; bind: (count: () => number) => void } {
  const spy = spyPen();
  const inkAtFlush: number[] = [];
  let count = () => 0;
  const pen: SpyPen = {
    ...spy,
    flush: (sink, layer) => {
      inkAtFlush.push(count());
      spy.flush(sink, layer);
    },
  };
  return { pen, inkAtFlush, bind: (fn) => (count = fn) };
}

const strokes = (ops: Op[]) => ops.flatMap((op) => (op.t === "stroke" ? [op] : []));
const widthsOf = (ops: Op[], erase: boolean) => strokes(ops).filter((op) => (op.erase === true) === erase).map((op) => op.width);
const idsOf = (calls: PenCall[], prefix: string) => calls.filter((call) => call.stroke.id.startsWith(prefix));

describe("inkGround roads", () => {
  it("erases every road's fill only after every casing is down, so crossings and junctions come out clean", () => {
    // Bug: casing and erase interleaved per road, so the second road's casing is drawn across the first's fill.
    const { list, sheet, spec } = drawn();
    const ink = list.layers.ink;
    const fill = (cls: number) => Math.max([0, 4.2, 5.6, 8.2][cls] * sheet.k, [0, 2.2, 3, 4.2][cls]);
    const casing = (cls: number) => fill(cls) + 2 * sheet.weight(cls === 1 ? 1 : 2) * spec.weightScale[cls === 1 ? 1 : 2];
    const index = (op: Op) => ink.indexOf(op);
    const casings = strokes(ink).filter((op) => !op.erase && [1, 2, 3].some((c) => Math.abs(op.width - casing(c)) < 1e-6));
    const erases = strokes(ink).filter((op) => op.erase && [1, 2, 3].some((c) => Math.abs(op.width - fill(c)) < 1e-6));
    expect(casings.length).toBeGreaterThanOrEqual(2);
    expect(erases.length).toBe(casings.length);
    expect(Math.max(...casings.map(index))).toBeLessThan(Math.min(...erases.map(index)));
    for (const erase of erases) expect(erase.width).toBeLessThan(Math.min(...casings.map((op) => op.width)) + 20);
  });

  it("cuts a road into the classes it has reached at t, and draws a younger road as a trail", () => {
    // Bug: ignoring `t`, so a hamlet's lane is cased like an avenue; or the road drawn whole at every time.
    const early = drawn({ t: 0.05 });
    const middle = drawn({ t: 0.2 });
    const late = drawn({ t: 0.6 });
    const sheet = early.sheet;
    const street = 5.6 * sheet.k + 2 * sheet.weight(2);
    expect(widthsOf(early.list.layers.ink, false).some((w) => Math.abs(w - street) < 1e-6)).toBe(false);
    expect(widthsOf(middle.list.layers.ink, false).some((w) => Math.abs(w - street) < 1e-6)).toBe(false);
    expect(widthsOf(late.list.layers.ink, false).some((w) => Math.abs(w - street) < 1e-6)).toBe(true);
    const spy = spyPen();
    drawn({ t: 0.05, pen: spy });
    // Mill Lane runs along x = 0: a trail until t = 0.2, a lane after.
    expect(idsOf(spy.calls, "trail:0_").length).toBeGreaterThan(0);
    const grown = spyPen();
    drawn({ t: 0.6, pen: grown });
    expect(idsOf(grown.calls, "trail:0_").length).toBe(0);
  });

  it("makes the same pen calls for the ruled hand and the quill, a jitter apart", () => {
    // Bug: a hand-only branch that adds or drops a feature, so switching hand changes the map.
    const ruled = spyPen();
    const quill = spyPen();
    drawn({ hand: "surveyor", pen: ruled });
    drawn({ hand: "quill", pen: quill });
    const apart = (call: PenCall) => !/^(waterline|ripple|wall:\d+:tick)/.test(call.stroke.id);
    const key = (call: PenCall) => `${call.stroke.id}/${call.stroke.weight}`;
    const a = ruled.calls.filter(apart);
    const b = quill.calls.filter(apart);
    expect(a.map(key).sort()).toEqual(b.map(key).sort());
    const reach = (HAND_SPECS.quill.wobble + HAND_SPECS.surveyor.wobble + HAND_SPECS.quill.cornerJitter * 3.8) * 1.5;
    const byKey = new Map(b.map((call) => [key(call), call]));
    for (const call of a) {
      const other = byKey.get(key(call));
      expect(other).toBeDefined();
      if (!other || other.pts.length !== call.pts.length) continue;
      call.pts.forEach((value, i) => expect(Math.abs(value - other.pts[i])).toBeLessThanOrEqual(reach));
    }
  });
});

describe("inkGround ground and gardens", () => {
  it("leaves hachures out where the town has worn the ground, and draws them on land it has not reached", () => {
    // Bug: relief drawn through streets and houses, the stubble that made the reference read as noise.
    const model = testTown();
    model.ground.reach.values = model.ground.reach.values.map(() => 0.2);
    const early = spyPen();
    drawn({ t: 0.1, model, pen: early });
    expect(idsOf(early.calls, "relief:").length).toBeGreaterThan(0);
    const late = spyPen();
    drawn({ t: 0.5, model, pen: late });
    expect(idsOf(late.calls, "relief:").length).toBe(0);
  });

  it("draws no field strips or furrows in draft, and the rest of the ground still", () => {
    // Bug: a slider drag paying for hatching that is gone by the next frame.
    const final = spyPen();
    const draft = spyPen();
    drawn({ pen: final });
    drawn({ pen: draft, draft: true });
    expect(idsOf(final.calls, "strip:").length).toBeGreaterThan(0);
    expect(idsOf(draft.calls, "strip:").length).toBe(0);
    expect(idsOf(draft.calls, "furrow:").length).toBe(0);
    const draftIds = new Set(draft.calls.map((call) => call.stroke.id));
    for (const id of draftIds) expect(final.calls.some((call) => call.stroke.id === id)).toBe(true);
    expect(idsOf(draft.calls, "fieldedge:").length).toBe(idsOf(final.calls, "fieldedge:").length);
  });

  it("culls what the sheet does not show", () => {
    // Bug: a city of 50,000 drawing every field and garden it holds, not the ones on the sheet.
    const away: View = { cx: 900, cy: 900, width: 200 };
    const spy = spyPen();
    drawn({ view: away, pen: spy });
    expect(spy.calls.length).toBe(0);
  });
});

describe("inkGround squares and bridges", () => {
  it("clears the road casings inside a square before it outlines the square", () => {
    // Bug: the outline drawn first, so the casings of roads that end in the square run on across it.
    const watch = watched();
    const list = createOpList();
    const spec = HAND_SPECS.surveyor;
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    watch.bind(() => list.layers.ink.length);
    inkGround(
      { town: townAt(testTown(), 1), t: 1, sheet, hand: spec, mood: moodSpec(DEFAULT_MOOD, spec), culture: "human", decline: "none", pen: watch.pen, brush: createBrush(PAINT_SPECS.flat, moodSpec(DEFAULT_MOOD, spec), sheet), furniture: proceduralFurniture },
      list,
    );
    const outline = watch.pen.calls.findIndex((call) => call.stroke.id.startsWith("square:"));
    expect(outline).toBeGreaterThanOrEqual(0);
    const erasedBefore = list.layers.ink.slice(0, watch.inkAtFlush[watch.pen.flushes.findIndex((f) => f.after > outline)]);
    expect(erasedBefore.some((op) => op.t === "fill" && op.erase === true)).toBe(true);
  });

  it("lays stepping stones for a ford and a deck with rails for a bridge", () => {
    // Bug: a bridge drawn from the first day, or a ford with no mark at all.
    const ford = drawn({ t: 0.1 });
    expect(ford.list.layers.ink.some((op) => op.t === "discs" && op.outline !== undefined)).toBe(true);
    const spy = spyPen();
    drawn({ t: 0.1, pen: spy });
    expect(idsOf(spy.calls, "bridge:").length).toBe(0);
    const built = spyPen();
    drawn({ t: 0.5, pen: built });
    expect(idsOf(built.calls, "bridge:").filter((c) => c.stroke.id.includes(":rail:")).length).toBe(2);
  });
});

describe("inkGround as a whole", () => {
  it("never writes to the model and draws the same ops twice", () => {
    // Bug: a renderer that tidies the town it was given, or one that keeps state between draws.
    const model = testTown();
    const freeze = (value: unknown): void => {
      if (typeof value !== "object" || value === null || Object.isFrozen(value)) return;
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    };
    freeze(model);
    const a = drawn({ model, hand: "quill" });
    const b = drawn({ model, hand: "quill" });
    const plain = (list: typeof a.list) => JSON.stringify(list.layers, (_, value) => (ArrayBuffer.isView(value) ? Array.from(value as Float32Array) : value));
    expect(plain(a.list)).toBe(plain(b.list));
  });

  it("inks without colour: the ink layer holds no pigment in any paint", () => {
    // Bug: a paint leaking into the linework, which would break "a paint changes colour only".
    const layers = (paint: Paint) => JSON.stringify(drawn({ paint }).list.layers.ink.map((op) => [op.t, "alpha" in op ? op.alpha : 0]));
    expect(layers("ink")).toBe(layers("watercolour"));
    expect(layers("flat")).toBe(layers("watercolour"));
  });
});

describe("inkGround wash keys", () => {
  /** Every wash's key by its id, with the order of the town's lots and roads as given. */
  function washKeys(model: TownModel, t = 1) {
    const keys = new Map<string, number>();
    const spec = HAND_SPECS.surveyor;
    const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
    const brush = { wash: (_shape: unknown, stroke: { id: string; key: number }) => void keys.set(stroke.id, stroke.key), flush: () => {} };
    inkGround({ town: townAt(model, t), t, sheet, hand: spec, mood: moodSpec(DEFAULT_MOOD, spec), culture: "human", decline: "none", pen: createPen(spec, sheet), brush, furniture: proceduralFurniture }, createOpList());
    return [...keys.entries()].sort();
  }

  it("keys the garden and road washes by what they are, not by the first garden or road in the list", () => {
    // Bug: the key came from the first garden (or first run of a road class) in the culled list, so a pan or a
    // grown town that changed which came first re-tinted and shifted every garden and road.
    const model = testTown();
    const reversed = { ...model, lots: model.lots.slice().reverse(), roads: model.roads.slice().reverse() };
    const before = washKeys(model);
    expect(before.some(([id]) => id.startsWith("gardens:"))).toBe(true);
    expect(before.some(([id]) => id.startsWith("road:"))).toBe(true);
    expect(washKeys(reversed)).toEqual(before);
  });

  it("keeps a road class's wash key as the town grows, though its first stretch is somewhere else", () => {
    // Bug: the key came from where the first run of the class began, which moves as the roads grow.
    const model = testTown();
    const early = new Map(washKeys(model, 0.35));
    const late = new Map(washKeys(model, 1));
    const shared = [...early.keys()].filter((id) => id.startsWith("road:") && late.has(id));
    expect(shared.length).toBeGreaterThan(0);
    for (const id of shared) expect(late.get(id)).toBe(early.get(id));
  });
});
