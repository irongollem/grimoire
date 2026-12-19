import { describe, expect, it } from "vitest";
import { overlaps } from "@/mapwright/lib/ink/collide";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { buildScene, type SceneInput } from "@/mapwright/lib/ink/scene";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { InkScene } from "@/mapwright/lib/ink/types";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { sheetFor } from "@/mapwright/lib/town/view";
import { HANDS, PAINTS, type InkOptions, DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";

const SIZE = { width: 1600, height: 1131 };

const options = (over: Partial<InkOptions> = {}): InkOptions => ({
  hand: "surveyor",
  paint: "watercolour",
  mood: DEFAULT_MOOD,
  culture: "human", decline: "none",
  units: "feet",
  labels: true,
  furniture: true,
  pins: [],
  title: {},
  ...over,
});

const input = (over: Partial<SceneInput> = {}): SceneInput => ({
  model: testTown(),
  t: 1,
  view: TEST_VIEW,
  size: SIZE,
  seed: TEST_SEED,
  options: options(),
  measure: fakeMeasurer,
  ...over,
});

const grown = generateTown({
  seed: 7,
  strokes: [],
  pins: [],
  population: 0,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});

const at = (model: TownModel, souls: number, over: Partial<SceneInput> = {}) => {
  const t = bornForPopulation(souls);
  return buildScene(input({ model, t, seed: 7, view: sheetFor(model, t, SIZE.width / SIZE.height), ...over }));
};

const inkPoints = (scene: InkScene) =>
  scene.layers.ink.reduce((sum, op) => sum + ("shape" in op ? op.shape.points.length : 0), 0);

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const held of Object.values(value)) deepFreeze(held);
    Object.freeze(value);
  }
  return value;
}

describe("buildScene", () => {
  it.each([90, 600])("gives the same scene again, from a model that has been through JSON (%i souls)", (souls) => {
    // Bug: a counter or a cache keyed by object identity making a redraw differ from the first drawing.
    const first = at(grown, souls);
    expect(at(grown, souls)).toEqual(first);
    expect(at(JSON.parse(JSON.stringify(grown)) as TownModel, souls)).toEqual(first);
  });

  it("draws the same linework, lettering and furniture under every paint", () => {
    // Bug: a paint reaching the pen, so a change of paint needs the ink redrawn.
    const [first, ...others] = PAINTS.map((paint) => buildScene(input({ options: options({ paint }) })));
    for (const other of others) {
      expect(other.layers.ink).toEqual(first.layers.ink);
      expect(other.layers.letters).toEqual(first.layers.letters);
      expect(other.layers.furniture).toEqual(first.layers.furniture);
    }
  });

  it("letters the same things in every hand", () => {
    // Bug: a hand that loses a name from the map rather than writing it differently.
    const named = HANDS.map((hand) => {
      const scene = buildScene(input({ options: options({ hand }) }));
      return [...scene.placed.map((label) => label.id), ...scene.dropped].sort();
    });
    expect(named[0].length).toBeGreaterThan(3);
    for (const ids of named) expect(ids).toEqual(named[0]);
  });

  it("leaves a frozen model as it found it", () => {
    // Bug: the renderer writing to the cached model, which the next drawing then reads.
    const model = deepFreeze(testTown());
    for (const hand of HANDS) expect(() => buildScene(input({ model, options: options({ hand }) }))).not.toThrow();
  });

  it.each([600, 7200])("never puts one name over another (%i souls)", (souls) => {
    // Bug: a second lettering pass, or pins and names placed without seeing each other.
    for (const model of [grown, testTown()]) {
      const boxes = at(model, souls).placed.map((label) => label.boxes);
      const clashes = boxes.flatMap((mine, i) =>
        boxes.slice(i + 1).filter((theirs) => mine.some((a) => theirs.some((b) => overlaps(a, b)))),
      );
      expect(clashes).toEqual([]);
    }
  });

  it("leaves out the ground and wash, and only them, when the base is held already", () => {
    // Bug: a partial build that shifts the linework it is meant to sit on.
    const whole = buildScene(input());
    const part = buildScene(input({ parts: { base: false, ink: true } }));
    expect(part.layers.ground).toEqual([]);
    expect(part.layers.wash).toEqual([]);
    expect(part.images.ground).toBeUndefined();
    expect(part.layers.ink).toEqual(whole.layers.ink);
    expect(part.layers.letters).toEqual(whole.layers.letters);
  });

  it("lists no ink when the ink is held already, and keeps the names where they were", () => {
    // Bug: names moving because the linework was not drawn this time.
    const whole = buildScene(input());
    const part = buildScene(input({ parts: { base: true, ink: false } }));
    expect(part.layers.ink).toEqual([]);
    expect(part.layers.wash).toEqual(whole.layers.wash);
    expect(part.placed).toEqual(whole.placed);
  });

  it("draws less in draft, and letters the same", () => {
    // Bug: the quality flag not reaching the drawing, or moving the names when the slider is released.
    const quill = options({ hand: "quill" });
    const draft = at(grown, 2800, { options: quill, quality: "draft" });
    const final = at(grown, 2800, { options: quill, quality: "final" });
    expect(inkPoints(draft)).toBeLessThan(inkPoints(final));
    expect(draft.placed).toEqual(final.placed);
  });

  it("stands the town up only in the monk's hand", () => {
    // Bug: both projections drawn over each other, or neither.
    expect(buildScene(input()).counts.standing).toBe(0);
    expect(buildScene(input({ options: options({ hand: "monk" }) })).counts.standing).toBeGreaterThan(0);
  });
});
