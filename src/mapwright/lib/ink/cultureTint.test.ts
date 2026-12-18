import { describe, expect, it } from "vitest";
import { house, plan, rect, townWith } from "@/mapwright/lib/ink/cultureTestKit";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { roofInk, roofTint } from "@/mapwright/lib/ink/cultureTint";
import { CULTURES, DEFAULT_MOOD, type Culture, type Mood } from "@/mapwright/public/ink";

const OTHERS = CULTURES.filter((culture): culture is Exclude<Culture, "human"> => culture !== "human");
const night: Mood = { ...DEFAULT_MOOD, light: "night" };
const winter: Mood = { ...DEFAULT_MOOD, season: "winter" };
const spec = (mood: Mood) => moodSpec(mood, HAND_SPECS.surveyor);

describe("the colour a culture lays over its roofs", () => {
  it("is none for the human roof, in every mood and at every height", () => {
    // Bug: the human roof tinted, so every old map is redrawn.
    for (const mood of [DEFAULT_MOOD, night, winter]) for (const city of [0, 1]) {
      expect(roofTint("human", spec(mood), city)).toBeNull();
      expect(roofInk("human", spec(mood), city)).toBeNull();
    }
  });

  it("gives each other people its own colour, told apart by day, night and snow", () => {
    // Bug: the three tints one grey, so under a night or a winter the peoples look alike.
    for (const mood of [DEFAULT_MOOD, night, winter]) {
      const tints = OTHERS.map((culture) => roofTint(culture, spec(mood), 0)?.rgb.join(","));
      expect(new Set(tints).size).toBe(3);
    }
    const inks = OTHERS.map((culture) => roofInk(culture, spec(night), 0)?.join(","));
    expect(inks.every(Boolean)).toBe(true);
    expect(new Set(inks).size).toBe(3);
  });

  it("is laid thicker where the roof has no colour of its own, and in a city", () => {
    // Bug: one strength for all, so snow and lamplight roofs stay pale and a city of thousands reads as the human one.
    for (const culture of OTHERS) {
      const day = roofTint(culture, spec(DEFAULT_MOOD), 0)!.alpha;
      expect(roofTint(culture, spec(night), 0)!.alpha).toBeGreaterThan(day);
      expect(roofTint(culture, spec(winter), 0)!.alpha).toBeGreaterThan(day);
      expect(roofTint(culture, spec(DEFAULT_MOOD), 1)!.alpha).toBeGreaterThan(day);
    }
  });

  it("inks the outlines in the culture's hue under a night and in a city, and leaves a day's town in the hand's ink", () => {
    // Bug: every outline the hand's one pale ink at night, so the town is lit alike whoever built it.
    for (const culture of OTHERS) {
      expect(roofInk(culture, spec(DEFAULT_MOOD), 0)).toBeNull();
      expect(roofInk(culture, spec(DEFAULT_MOOD), 1)).not.toBeNull();
      expect(roofInk(culture, spec(night), 0)).not.toBeNull();
    }
  });
});

describe("a culture's colour in the plan", () => {
  const town = () => townWith(house("b1", rect(0, 0, 24, 8)), house("b2", rect(40, 0, 52, 12)));
  const tints = (culture: Culture, mood: Mood, over = {}) => {
    const { list } = plan(culture, { town: town(), mood, ...over });
    const want = roofTint(culture, spec(mood), 0)?.rgb;
    return list.layers.ink.filter((op) => op.t === "fill" && !op.erase && want && op.rgb.join(",") === want.join(","));
  };

  it("fills the roofs with it under snow and lamplight, once, and the human roof with nothing", () => {
    // Bug: the tint computed and never laid, or laid once a house.
    for (const mood of [winter, night]) {
      for (const culture of OTHERS) expect(tints(culture, mood)).toHaveLength(1);
      const { list } = plan("human", { town: town(), mood });
      expect(list.layers.ink.filter((op) => op.t === "fill" && !op.erase && op.alpha > 0.3)).toHaveLength(0);
    }
  });

  it("outlines the houses in the night hue, and in the hand's ink for the human", () => {
    // Bug: the hue picked and the outlines still drawn in the hand's pale ink.
    for (const culture of OTHERS) {
      const hue = roofInk(culture, spec(night), 0)!;
      const outline = plan(culture, { town: town(), mood: night }).spy.calls.filter((c) => c.kind === "edges" && c.closed && c.stroke.id === "building");
      expect(outline.length).toBeGreaterThan(0);
      for (const c of outline) expect(c.stroke.rgb).toEqual(hue);
    }
    for (const c of plan("human", { town: town(), mood: night }).spy.calls.filter((c) => c.stroke.id === "building")) expect(c.stroke.rgb).toBeUndefined();
  });
});
