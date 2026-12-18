/*
 * What the decline tests of the land share (#1456): the fixture town drawn whole in any hand, paint and decline, the
 * digest of what was drawn, and the ops of the ink layer. Test only; nothing in the renderer imports this.
 */
import { createBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, fakeMeasurer, spyPen } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { buildScene } from "@/mapwright/lib/ink/scene";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { DrawInput, InkScene, Op } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD, type Decline, type Hand, type InkOptions, type Paint } from "@/mapwright/public/ink";
import { townAt } from "@/mapwright/lib/town/view";
import type { TownModel } from "@/mapwright/public/town";

export const SIZE = { width: 1600, height: 1131 };

export function sceneOf(hand: Hand, paint: Paint, decline: Decline, over: Partial<InkOptions> = {}, model: TownModel = testTown()): InkScene {
  const options = { hand, paint, mood: DEFAULT_MOOD, culture: "human", decline, units: "feet", labels: true, furniture: true, pins: [], title: {}, ...over } as InkOptions;
  return buildScene({ model, t: 1, view: TEST_VIEW, size: SIZE, seed: TEST_SEED, options, measure: fakeMeasurer });
}

/** FNV-1a over every op's numbers and strings and the image bytes (lettering left out). */
export function digestOf(scene: InkScene): string {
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
  for (const layer of Object.keys(scene.layers).sort()) {
    str(layer);
    walk(scene.layers[layer as keyof typeof scene.layers].filter((op: Op) => op.t !== "glyph"));
  }
  return (h >>> 0).toString(16);
}

/** A layer's drawing input over the fixture (or another town) with a spy pen, and the list the ops go to. */
export function inputOf(decline: Decline, hand: Hand = "surveyor", model: TownModel = testTown(), seed = TEST_SEED) {
  const spec = HAND_SPECS[hand];
  const mood = moodSpec(DEFAULT_MOOD, spec);
  const sheet = makeSheet(TEST_VIEW, SIZE, seed);
  const pen = spyPen();
  const input: DrawInput = {
    town: townAt(model, 1), t: 1, sheet, hand: spec, mood, culture: "human", decline, pen,
    brush: createBrush(PAINT_SPECS.watercolour, mood, sheet), furniture: proceduralFurniture,
  };
  return { input, pen, list: createOpList() };
}
