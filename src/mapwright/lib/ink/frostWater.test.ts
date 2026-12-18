import { describe, expect, it } from "vitest";
import { createBrush } from "@/mapwright/lib/ink/brush";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { freezeOf } from "@/mapwright/lib/ink/frostWater";
import { inkWater, washWater } from "@/mapwright/lib/ink/inkWater";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { createOpList, spyPen } from "@/mapwright/lib/ink/opList";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { DrawInput } from "@/mapwright/lib/ink/types";
import { townAt } from "@/mapwright/lib/town/view";
import { DEFAULT_MOOD, type Decline, type DeclineCause, type Hand, type Mood } from "@/mapwright/public/ink";

const SIZE = { width: 1600, height: 1131 };

function draw(o: { hand?: Hand; mood?: Mood; decline?: Decline; cause?: DeclineCause }) {
  const spec = HAND_SPECS[o.hand ?? "quill"];
  const mood = moodSpec(o.mood ?? DEFAULT_MOOD, spec);
  const sheet = makeSheet(TEST_VIEW, SIZE, TEST_SEED);
  const pen = spyPen();
  const brush = createBrush(PAINT_SPECS.flat, mood, sheet);
  const input: DrawInput = { town: townAt(testTown(), 1), t: 1, sheet, hand: spec, mood, culture: "human", decline: o.decline ?? "none", ...(o.cause && { cause: o.cause }), pen, brush, furniture: proceduralFurniture };
  const list = createOpList();
  washWater(input);
  inkWater(input, list);
  const ink = list.layers.ink;
  return {
    calls: pen.calls,
    ink,
    sheets: ink.filter((op) => op.t === "fill"),
    leads: ink.filter((op) => op.t === "stroke" && op.rgb.join() === mood.pigment("water").join()),
    cracks: pen.calls.filter((c) => c.stroke.id.startsWith("crack:")),
    flow: pen.calls.filter((c) => /^(ripple|waterline):/.test(c.stroke.id)),
    snow: ink.filter((op) => op.t === "stroke" && op.alpha >= 0.8 && op.width > 8),
  };
}
const WINTER: Mood = { light: "day", season: "winter", water: "water" };
const sheetAlpha = (d: ReturnType<typeof draw>) => (d.sheets[0] && d.sheets[0].t === "fill" ? d.sheets[0].alpha : 0);
const key = (d: ReturnType<typeof draw>) => JSON.stringify([d.ink, d.calls]);

describe("frost freezes the water", () => {
  it.each(["monk", "surveyor", "quill"] as const)("%s: a sheet of ice lies over the river and nothing flows", (hand) => {
    // Bug: frost left the river open (no sheet), or kept its ripples and waterlines running under the ice.
    const plain = draw({ hand, decline: "ruined" });
    const frost = draw({ hand, decline: "ruined", cause: "frost" });
    expect(plain.sheets).toHaveLength(0);
    expect(frost.sheets).toHaveLength(1);
    expect(frost.flow).toHaveLength(0);
    expect(frost.cracks.length).toBeGreaterThan(0);
  });

  it("freezes in a summer mood too, and by night with a darker ice", () => {
    // Bug: frost gated on the winter season, or one ice colour that glares on a night sheet.
    const day = draw({ decline: "ruined", cause: "frost" });
    const night = draw({ decline: "ruined", cause: "frost", mood: { light: "night", season: "summer", water: "water" } });
    expect(night.sheets).toHaveLength(1);
    const lum = (d: typeof day) => (d.sheets[0].t === "fill" ? d.sheets[0].rgb.reduce((a, b) => a + b, 0) : 0);
    expect(lum(night)).toBeLessThan(lum(day));
  });

  it("winter on top of frost freezes harder than winter alone and than frost alone", () => {
    // Bug: winter and frost not adding up: the same ice as frost in summer, or winter's margin standing in for the sheet.
    const both = draw({ decline: "ruined", cause: "frost", mood: WINTER });
    const frost = draw({ decline: "ruined", cause: "frost" });
    const winter = draw({ decline: "ruined", mood: WINTER });
    expect(winter.sheets).toHaveLength(0);
    expect(both.cracks.length).toBeGreaterThan(frost.cracks.length);
    expect(both.cracks[0].stroke.weight).toBeGreaterThan(frost.cracks[0].stroke.weight);
    expect(sheetAlpha(both)).toBeGreaterThan(sheetAlpha(frost));
    expect(both.snow.length).toBeGreaterThan(frost.snow.length);
  });

  it("waning leaves dark leads of open water, ruined and abandoned freeze wall to wall", () => {
    // Bug: every step frozen the same, so a waning town has no open water left in the middle of its river.
    const waning = draw({ decline: "waning", cause: "frost" });
    const ruined = draw({ decline: "ruined", cause: "frost" });
    const abandoned = draw({ decline: "abandoned", cause: "frost" });
    expect(waning.leads.length).toBeGreaterThan(0);
    expect(ruined.leads).toHaveLength(0);
    expect(abandoned.leads).toHaveLength(0);
    expect(sheetAlpha(waning)).toBeLessThan(sheetAlpha(ruined));
    expect(sheetAlpha(ruined)).toBeLessThan(sheetAlpha(abandoned));
  });

  it("is deterministic: the same draw twice is the same ice", () => {
    // Bug: ice placed by draw order or Math.random, so a pan or a redraw shuffles the cracks.
    expect(key(draw({ decline: "waning", cause: "frost" }))).toBe(key(draw({ decline: "waning", cause: "frost" })));
  });
});

describe("what frost never touches", () => {
  it("a cause with decline none, and decline with no cause, draw the water as before", () => {
    // Bug: the freeze keyed on the cause alone, so an intact town froze, or on decline alone so every fall froze.
    const plain = key(draw({}));
    expect(key(draw({ cause: "frost" }))).toBe(plain);
    expect(draw({ decline: "ruined" }).sheets).toHaveLength(0);
    expect(freezeOf({ cause: "frost", decline: "none", mood: moodSpec(DEFAULT_MOOD, HAND_SPECS.quill) } as DrawInput)).toBeNull();
  });

  it("the mood's own ice keeps drawing as it did, frost or not", () => {
    // Bug: frost re-freezing water that is already ice, doubling its sheet and cracks.
    const ice: Mood = { light: "day", season: "summer", water: "ice" };
    expect(key(draw({ mood: ice, decline: "ruined", cause: "frost" }))).toBe(key(draw({ mood: ice, decline: "ruined" })));
  });
});
