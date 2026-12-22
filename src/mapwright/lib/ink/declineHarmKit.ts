/*
 * What the fire and flood drawing tests share (#1456): a harm you write out field by field, and a draw input with a
 * spy pen and a recording brush. Test only.
 */
import { house, rect, townWith } from "@/mapwright/lib/ink/cultureTestKit";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import type { Harm } from "@/mapwright/lib/ink/harm";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW } from "@/mapwright/lib/ink/testTown";
import type { Brush, DrawInput, Shape, WashStroke } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD, type Decline, type Hand, type Mood } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";
import type { View } from "@/mapwright/public/types";

/** A harm that reaches nothing until told to. Fire and flood are on where a field is given. */
export const harmed = (over: Partial<Harm> = {}): Harm => ({
  decline: "none",
  fire: !!over.burn,
  flood: !!over.depth,
  rest: 1,
  burn: () => 0,
  depth: () => -1,
  floodRings: () => [rect(-60, -40, 60, 40)],
  ...over,
});

/** Twenty houses of 10 x 8 metres round the middle of the view. */
export const houses = (): TownModel => {
  const town = townWith(...Array.from({ length: 20 }, (_, i) => house(`h${i}`, rect(-60 + (i % 5) * 24, -40 + Math.floor(i / 5) * 20, -50 + (i % 5) * 24, -32 + Math.floor(i / 5) * 20))));
  town.roads = [];
  town.water = [];
  town.squares = [];
  town.blocks = [];
  return town;
};

export interface Asked {
  decline?: Decline;
  cause?: DrawInput["cause"];
  harm?: Harm;
  mood?: Partial<Mood>;
  hand?: Hand;
  inkOnly?: boolean;
  quality?: DrawInput["quality"];
  view?: View;
}

export function harmInput(town: TownModel, asked: Asked = {}) {
  const sheet = makeSheet(asked.view ?? TEST_VIEW, { width: 1600, height: 1131 }, TEST_SEED);
  const hand = HAND_SPECS[asked.hand ?? "quill"];
  const spy = spyPen();
  const sink = createOpList();
  const washes: WashStroke[] = [];
  const shapes: Shape[] = [];
  const brush: Brush = { wash: (shape, stroke) => void (washes.push(stroke), shapes.push(shape)), flush: () => {} };
  const input = {
    town,
    t: 1,
    sheet,
    hand,
    mood: moodSpec({ ...DEFAULT_MOOD, ...asked.mood }, hand),
    culture: "human" as const,
    decline: asked.decline ?? "none",
    cause: asked.cause,
    harm: asked.harm,
    pen: spy,
    brush,
    furniture: proceduralFurniture,
    quality: asked.quality ?? ("final" as const),
    inkOnly: asked.inkOnly,
  };
  const strokes = (id: string) => spy.calls.filter((c) => c.stroke.id === id);
  const washIds = () => washes.map((w) => w.id);
  const discs = () => sink.layers.ink.flatMap((op) => (op.t === "discs" ? [...op.xyr] : []));
  return { input, spy, sink, washes, shapes, strokes, washIds, discs };
}
