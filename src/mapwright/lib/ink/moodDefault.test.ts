import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { PIGMENTS } from "@/mapwright/lib/ink/palette";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import { DEFAULT_MOOD, HANDS, PAINTS, type Hand, type InkOptions, type Paint } from "@/mapwright/public/ink";
import type { InkScene } from "@/mapwright/lib/ink/types";

const SIZE = { width: 1600, height: 1131 };

const fixture = testTown();

/** Recorded from the renderer as it was before moods existed (testTown at t 1, the first story's code). */
const BEFORE_MOODS: Record<string, string> = {
  "surveyor/watercolour": "8aa1cdb7",
  "surveyor/flat": "7727f28f",
  "surveyor/ink": "d947847f",
  "quill/watercolour": "d467ed8",
  "quill/flat": "56364ac8",
  "quill/ink": "8fda0710",
  "monk/watercolour": "38b1cbd8",
  "monk/flat": "e54ca0bc",
  "monk/ink": "ee57df8c"
};;

/** FNV-1a over every op's numbers and strings, and the image bytes: any change to a drawn op moves it. */
export function sceneDigest(scene: InkScene): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h = Math.imul(h ^ (n & 0xffff), 0x01000193);
    h = Math.imul(h ^ ((n >>> 16) & 0xffff), 0x01000193);
  };
  const num = (v: number) => mix(Math.round(v * 1000));
  const str = (s: string) => {
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  };
  const walk = (value: unknown): void => {
    if (typeof value === "number") num(value);
    else if (typeof value === "string") str(value);
    else if (typeof value === "boolean") mix(value ? 1 : 2);
    else if (value instanceof Float32Array || value instanceof Uint32Array || value instanceof Uint8ClampedArray) {
      for (let i = 0; i < value.length; i++) num(value[i]);
    } else if (Array.isArray(value)) {
      mix(value.length);
      for (const item of value) walk(item);
    } else if (value && typeof value === "object") {
      for (const key of Object.keys(value).sort()) {
        str(key);
        walk((value as Record<string, unknown>)[key]);
      }
    }
  };
  // Lettering is another executor's (curved names) and is left out; every other op counts.
  for (const layer of Object.keys(scene.layers).sort()) {
    str(layer);
    walk(scene.layers[layer as keyof typeof scene.layers].filter((op) => op.t !== "glyph"));
  }
  for (const name of Object.keys(scene.images).sort()) {
    const image = scene.images[name as keyof typeof scene.images];
    if (image) walk(image.rgba);
  }
  return (h >>> 0).toString(16);
}

export function sceneOf(hand: Hand, paint: Paint, over: Partial<InkOptions> = {}): InkScene {
  const options = {
    hand, paint, mood: DEFAULT_MOOD, culture: "human", decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {}, ...over,
  } as InkOptions;
  return buildScene({ model: fixture, t: 1, view: TEST_VIEW, size: SIZE, seed: TEST_SEED, options, measure: fakeMeasurer });
}

describe("the default mood", () => {
  it.each(HANDS.flatMap((hand) => PAINTS.map((paint) => [hand, paint] as const)))(
    "draws %s in %s exactly as the renderer did before moods",
    (hand, paint) => {
      // Bug: a mood's colour, mark or reorder leaking into a recipe that never chose one: every old map redrawn.
      expect(sceneDigest(sceneOf(hand, paint))).toBe(BEFORE_MOODS[`${hand}/${paint}`]);
    },
  );

  it("hands back the sheet's own hand and the palette's own pigments", () => {
    // Bug: a copy of the hand or a re-mixed pigment, which draws the same today and drifts the first time either changes.
    for (const hand of HANDS) {
      const spec = moodSpec(DEFAULT_MOOD, HAND_SPECS[hand]);
      expect(spec.hand).toBe(HAND_SPECS[hand]);
      for (const [name, rgb] of Object.entries(PIGMENTS)) expect(spec.pigment(name as keyof typeof PIGMENTS)).toBe(rgb);
      expect(moodSpec({ ...DEFAULT_MOOD }, HAND_SPECS[hand])).toBe(spec);
    }
  });

  it("draws the same scene on a second build", () => {
    // Bug: a cache or a counter in the mood's marks making a redraw differ from the first drawing.
    expect(sceneOf("quill", "flat")).toEqual(sceneOf("quill", "flat"));
  });
});
