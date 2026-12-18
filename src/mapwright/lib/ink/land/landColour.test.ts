import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { BIOME_TONE, climateTone, landAlpha, landTone } from "@/mapwright/lib/ink/land/landColour";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import type { Rgb } from "@/mapwright/lib/ink/types";
import { biomeOf } from "@/mapwright/lib/land/biome";
import { DEFAULT_MOOD, type Mood } from "@/mapwright/public/ink";
import { BIOMES, type Biome } from "@/mapwright/public/land";

const hand = HAND_SPECS.quill;
const mood = (over: Partial<Mood> = {}) => moodSpec({ ...DEFAULT_MOOD, ...over }, hand);
const DAY = mood();

/** A warmth and a wetness squarely inside each biome's own country. */
const COUNTRY: Record<Biome, [warmth: number, wetness: number]> = {
  ice: [0.05, 0.5],
  tundra: [0.25, 0.4],
  taiga: [0.25, 0.75],
  grass: [0.5, 0.62],
  steppe: [0.5, 0.25],
  sand: [0.8, 0.25],
  savanna: [0.8, 0.52],
  jungle: [0.85, 0.8],
};

const distance = (a: Rgb, b: Rgb) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
const luma = (c: Rgb) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const node = (biome: Biome, over: { ridge?: number; warmth?: number; wetness?: number } = {}) => {
  const [warmth, wetness] = COUNTRY[biome];
  return { warmth: over.warmth ?? warmth, wetness: over.wetness ?? wetness, ridge: over.ridge ?? 0, biome: BIOMES.indexOf(biome) };
};

describe("the land's ground colour", () => {
  it("gives each of the eight biomes its own colour where its climate lies", () => {
    // Bug: two biomes painted alike (a table that repeats a paint), so a taiga reads as a grassland.
    const tones = BIOMES.map((biome) => {
      const [warmth, wetness] = COUNTRY[biome];
      expect(biomeOf(warmth, wetness, 0, 0, 0)).toBe(biome);
      return landTone(node(biome), DAY);
    });
    for (let a = 0; a < tones.length; a++) {
      for (let b = a + 1; b < tones.length; b++) expect(distance(tones[a], tones[b]), `${BIOMES[a]} and ${BIOMES[b]}`).toBeGreaterThan(14);
    }
  });

  it("follows the climate smoothly across a seam", () => {
    // Bug: a hard step where warmth or wetness crosses a biome's edge, which draws a ruled line across the country.
    for (const [warmth, wetness] of [[0.36, 0.5], [0.62, 0.5], [0.13, 0.5], [0.45, 0.4], [0.7, 0.47]] as const) {
      const a = climateTone(warmth - 0.002, wetness);
      const b = climateTone(warmth + 0.002, wetness);
      expect(distance(a, b)).toBeLessThan(14);
      const c = climateTone(warmth, wetness - 0.002);
      const d = climateTone(warmth, wetness + 0.002);
      expect(distance(c, d)).toBeLessThan(14);
    }
  });

  it("paints what the brush decided, whatever the climate says", () => {
    // Bug: a brushed desert in a rainforest's climate painted green (the climate read instead of the biome).
    const brushed = { warmth: 0.85, wetness: 0.8, ridge: 0, biome: BIOMES.indexOf("sand") };
    expect(distance(landTone(brushed, DAY), BIOME_TONE.sand)).toBeLessThan(2);
    const frozen = { warmth: 0.85, wetness: 0.8, ridge: 0, biome: BIOMES.indexOf("ice") };
    expect(distance(landTone(frozen, DAY), BIOME_TONE.ice)).toBeLessThan(2);
    // Left alone, the same climate is jungle.
    expect(distance(landTone(node("jungle"), DAY), BIOME_TONE.jungle)).toBeLessThan(2);
  });

  it("shows rock where the ground is mountain, and more as it climbs", () => {
    // Bug: a range painted in the meadow's green, so it vanishes into the plain.
    const plain = landTone(node("grass"), DAY);
    const hill = landTone(node("grass", { ridge: 0.3 }), DAY);
    const peak = landTone(node("grass", { ridge: 0.6 }), DAY);
    expect(distance(plain, hill)).toBeGreaterThan(6);
    expect(distance(hill, peak)).toBeGreaterThan(6);
  });

  it("is darker at night than by day", () => {
    // Bug: a night sheet whose land keeps its daylight colours on dark paper.
    for (const biome of BIOMES) expect(luma(landTone(node(biome), mood({ light: "night" })))).toBeLessThan(luma(landTone(node(biome), DAY)) - 20);
  });

  it("is paler in winter than in summer, most of all in the cold", () => {
    // Bug: a winter that leaves the land green, or whitens the tropics as much as the tundra.
    const winter = mood({ season: "winter" });
    for (const biome of ["taiga", "grass", "tundra"] as const) expect(luma(landTone(node(biome), winter))).toBeGreaterThan(luma(landTone(node(biome), DAY)) + 8);
    const coldGain = luma(landTone(node("taiga"), winter)) - luma(landTone(node("taiga"), DAY));
    const hotGain = luma(landTone(node("jungle"), winter)) - luma(landTone(node("jungle"), DAY));
    expect(coldGain).toBeGreaterThan(hotGain);
  });

  it("turns the greens in autumn and spring and leaves sand and ice alone", () => {
    // Bug: a season that tints a desert green.
    const autumn = mood({ season: "autumn" });
    expect(distance(landTone(node("grass"), autumn), landTone(node("grass"), DAY))).toBeGreaterThan(20);
    expect(distance(landTone(node("sand"), autumn), landTone(node("sand"), DAY))).toBeLessThan(8);
    expect(distance(landTone(node("ice"), autumn), landTone(node("ice"), DAY))).toBeLessThan(4);
  });

  it("lays the cold ground on thicker", () => {
    // Bug: a tundra as thin a wash as a meadow, which loses the pale of the north.
    expect(landAlpha(0.05)).toBeGreaterThan(landAlpha(0.5));
  });
});

describe("the cold north and the hot south read as their own country", () => {
  it("lays ice paler than grass, and tundra apart from taiga", () => {
    // Bug: ice painted as dull as the grass beside it, tundra and taiga one colour: a cold preset that looks temperate.
    const ice = landTone(node("ice"), DAY);
    const grass = landTone(node("grass"), DAY);
    expect(luma(ice) - luma(grass)).toBeGreaterThan(30);
    expect(distance(landTone(node("tundra"), DAY), landTone(node("taiga"), DAY))).toBeGreaterThan(30);
  });

  it("lays sand and savanna ochre apart from grass", () => {
    // Bug: the hot country painted green like the temperate, so the south shows no desert.
    const grass = landTone(node("grass"), DAY);
    expect(distance(landTone(node("sand"), DAY), grass)).toBeGreaterThan(60);
    expect(landTone(node("sand"), DAY)[0] - landTone(node("sand"), DAY)[2]).toBeGreaterThan(60);
  });
});
