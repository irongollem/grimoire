/*
 * What the decline tests share (#1456): a town of the houses and landmarks you name, the buildings' layers drawn
 * over it with a spy pen and a recording brush, and a digest of what they drew. Test only.
 */
import { landmarkFalls } from "@/mapwright/lib/ink/declineBuildings";
import { houseState, type HouseState } from "@/mapwright/lib/ink/declineBuildings";
import { house, rect, townWith, SIZE } from "@/mapwright/lib/ink/cultureTestKit";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { inkLights } from "@/mapwright/lib/ink/inkLights";
import { inkStanding } from "@/mapwright/lib/ink/inkMonk";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { createOpList, spyPen, type SpyPen } from "@/mapwright/lib/ink/opList";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { TEST_SEED, TEST_VIEW } from "@/mapwright/lib/ink/testTown";
import type { Brush, Op, WashStroke } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD, type Culture, type Decline, type Hand, type Mood } from "@/mapwright/public/ink";
import type { TownModel } from "@/mapwright/public/town";

export const NIGHT: Mood = { light: "night", season: "summer", water: "water" };

export interface Drawn {
  spy: SpyPen;
  washes: WashStroke[];
  ops: Op[];
}

/** The ids `a0, a1, ...` whose house is in this state at this decline, the first `n` of them. */
export function idsIn(state: HouseState, decline: Decline, n: number, prefix = "h"): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < n && i < 4000; i++) if (houseState(TEST_SEED, decline, `${prefix}${i}`) === state) out.push(`${prefix}${i}`);
  return out;
}

/** A landmark id that has fallen (or has not) at this decline. */
export function landmarkIdWhere(fallen: boolean, decline: Decline): string {
  for (let i = 0; i < 4000; i++) if (landmarkFalls(TEST_SEED, decline, `L${i}`) === fallen) return `L${i}`;
  throw new Error("no such landmark id");
}

/** Houses of 10 x 8 metres in a grid across the view, with the ids given. */
export function townOf(ids: readonly string[]): TownModel {
  const town = townWith(...ids.map((id, i) => house(id, rect(-90 + (i % 8) * 24, -60 + Math.floor(i / 8) * 20, -80 + (i % 8) * 24, -52 + Math.floor(i / 8) * 20))));
  town.roads = [];
  town.water = [];
  town.squares = [];
  town.blocks = [];
  return town;
}

export function draw(hand: Hand, culture: Culture, town: TownModel, decline: Decline | undefined, mood: Mood = DEFAULT_MOOD, view = TEST_VIEW): Drawn {
  const sheet = makeSheet(view, SIZE, TEST_SEED);
  const spec = HAND_SPECS[hand];
  const spy = spyPen();
  const list = createOpList();
  const washes: WashStroke[] = [];
  const brush: Brush = { wash: (_shape, stroke) => void washes.push(stroke), flush: () => {} };
  const input = { town, t: 1, sheet, hand: spec, mood: moodSpec(mood, spec), culture, decline: decline as Decline, pen: spy, brush, furniture: proceduralFurniture, quality: "final" as const };
  if (hand === "monk") inkStanding(input, list);
  else inkRoofs(input, list);
  inkLights(input, list);
  return { spy, washes, ops: [...list.layers.ink, ...list.layers.wash] };
}

/** FNV-1a over everything a draw produced: pen calls, washes, ops. */
export function digestOf(drawn: Drawn): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h = Math.imul(h ^ (n & 0xffff), 0x01000193);
    h = Math.imul(h ^ ((n >>> 16) & 0xffff), 0x01000193);
  };
  const walk = (value: unknown): void => {
    if (typeof value === "number") mix(Math.round(value * 1000));
    else if (typeof value === "string") for (let i = 0; i < value.length; i++) mix(value.charCodeAt(i));
    else if (typeof value === "boolean") mix(value ? 1 : 2);
    else if (value instanceof Float32Array || value instanceof Uint32Array) for (let i = 0; i < value.length; i++) mix(Math.round(value[i] * 1000));
    else if (Array.isArray(value)) {
      mix(value.length);
      value.forEach(walk);
    } else if (value && typeof value === "object") {
      for (const key of Object.keys(value).sort()) {
        for (let i = 0; i < key.length; i++) mix(key.charCodeAt(i));
        walk((value as Record<string, unknown>)[key]);
      }
    }
  };
  walk(drawn.spy.calls);
  walk(drawn.washes);
  walk(drawn.ops);
  return (h >>> 0).toString(16);
}
