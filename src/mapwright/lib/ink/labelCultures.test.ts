import { describe, expect, it } from "vitest";
import type { TextMeasurer } from "@/mapwright/lib/ink/types";
import { buildScene, type SceneInput } from "@/mapwright/lib/ink/scene";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { districtStep, FONTS, fontsFor } from "@/mapwright/lib/ink/fonts";
import { labelAvoid, placeLabels, type Candidate } from "@/mapwright/lib/ink/labels";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import type { Box } from "@/mapwright/lib/ink/types";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { sheetFor } from "@/mapwright/lib/town/view";
import { CULTURES, DEFAULT_MOOD, HANDS, type Culture, type Hand } from "@/mapwright/public/ink";

const SIZE = { width: 1600, height: 1131 };
/** Capitals run wider than lowercase, as in the real faces, and Cinzel's widest; the fake measurer's flat half em hides both. */
const measurer: TextMeasurer = {
  width: (text, font) =>
    [...text].reduce((sum, ch) => sum + font.size * (ch !== ch.toLowerCase() ? Number(process.env.CAPS ?? 0.72) : Number(process.env.LOW ?? 0.5)) * (font.family === "Cinzel" ? 1.12 : 1), 0),
};
const MADE = CULTURES.filter((c): c is Exclude<Culture, "human"> => c !== "human");

const town = generateTown({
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

function dropped(hand: Hand, culture: Culture, souls: number): string[] {
  const t = bornForPopulation(souls);
  const input: SceneInput = {
    model: town,
    t,
    view: sheetFor(town, t, SIZE.width / SIZE.height),
    size: SIZE,
    seed: 7,
    options: { hand, paint: "watercolour", mood: DEFAULT_MOOD, culture, decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {} },
    measure: measurer,
  };
  return buildScene(input).dropped;
}

describe("a culture's lettering", () => {
  it.each(MADE.flatMap((culture) => HANDS.map((hand) => [culture, hand] as const)))(
    "keeps every district, place and water name the human lettering keeps (%s, %s)",
    (culture, hand) => {
      // Bug: wider capitals or a larger face crowd a district name out, so choosing a builders' culture
      // loses "Old Town" (seed 7, 2,800 souls) that the human sheet shows. Streets are a share and may differ.
      const lost = dropped(hand, culture, 2800).filter((id) => !id.startsWith("street:") && !dropped(hand, "human", 2800).includes(id));
      expect(lost).toEqual([]);
    },
    60000,
  );
});

describe("how a culture's name finds room", () => {
  const sheet = makeSheet({ cx: 0, cy: 0, width: 640 }, SIZE, 7);
  const none = labelAvoid({ ...town, roads: [], walls: [], landmarks: [] }, 1, sheet);
  const font = { family: "Alegreya", weight: 700, size: 80, style: "normal" as const, tracking: 0, caps: true };
  const name = (over: Partial<Candidate> = {}, wider = false): Candidate => ({
    id: "district:x",
    kind: "district",
    priority: 30,
    text: "Old",
    font,
    colour: "ink",
    alpha: 1,
    anchor: [0, 0],
    ref: "w",
    place: { form: "spaced", x: 800, y: 565, cos: 1, sin: 0, length: 0, step: 18.5, wider },
    ...over,
  });
  const lay = (candidate: Candidate, obstacles: Box[]) => placeLabels([candidate], obstacles, sheet, measurer, HAND_SPECS.quill, none);
  const wall = (y0: number, y1: number): Box => ({ x0: 0, y0, x1: SIZE.width, y1 });

  it("sets a culture's name smaller before dropping it, and a human name not at all", () => {
    // Bug: a culture's broader capitals dropped from a gap the human name's narrower ones fill.
    const slot = [wall(0, 520), wall(600, SIZE.height)];
    expect(lay(name(), slot).dropped).toEqual(["district:x"]);
    const { placed, dropped } = lay(name({ shrinks: [0.92, 0.84, 0.76, 0.6] }), slot);
    expect(dropped).toEqual([]);
    expect(placed[0].font.size).toBeLessThan(font.size);
  });

  it("looks further for room for a culture's name than the human one does", () => {
    // Bug: a culture's name stopping at the human search, three lines either way, and dropped where room is four lines off.
    const blocked = [wall(565 - 85, 565 + 85)];
    const small = { font: { ...font, size: 20 } };
    expect(lay(name(small, false), blocked).dropped).toEqual(["district:x"]);
    expect(lay(name(small, true), blocked).dropped).toEqual([]);
  });

  it("steps by the hand's own district size, so smaller capitals do not search a smaller neighbourhood", () => {
    // Bug: a culture's 14-unit capitals trying rows 20 units apart where the human's 18.5 try rows 26 apart.
    for (const hand of HANDS) {
      expect(districtStep(FONTS[hand])).toBe(FONTS[hand].district.size);
      for (const culture of MADE) expect(districtStep(fontsFor(hand, culture))).toBe(FONTS[hand === "surveyor" ? "surveyor" : "quill"].district.size);
    }
  });
});
