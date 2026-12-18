/*
 * Warmth and wetness of one place: functions of the point, its height and its mountains, never of a neighbour.
 * The seed's noise is worked out once per point (`weather`), and the finished warmth and wetness are settled once
 * the brush has had its say (`warmthOf`, `wetnessOf`), because a range stroke or a sea stroke changes both.
 */
import { fbm, type FbmSpec } from "@/mapwright/lib/noise";
import { stage } from "@/mapwright/lib/hash";
import { clamp, lerp, SHEET_H } from "@/mapwright/lib/land/params";
import type { LandClimate } from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

const WARM = stage("land.warm");
const RAIN_BIG = stage("land.rain.big");
const RAIN_SMALL = stage("land.rain.small");

/** One octave 131 km across (the canvas's 120 km), then one 33 km across. */
const SLOW: FbmSpec = { top: 17, bottom: 17, gain: 1 };
const FAST: FbmSpec = { top: 15, bottom: 15, gain: 1 };
/** What turns a finished octave sum (about +-0.45) into 0..1 about a half, as the canvas's value noise is. */
const UNIT = 0.7;

function unit(sum: number): number {
  return clamp(0.5 + UNIT * sum, 0, 1);
}

/** What the seed alone says about a point's weather: the warmth at sea level and the rain. */
export interface Weather {
  /** Before altitude and mountains take their share. */
  warmth: number;
  /** Before the coast does. */
  wetness: number;
}

export function weather(seed: Seed, climate: LandClimate, x: number, y: number, lod: number): Weather {
  const north = (y - -SHEET_H / 2) / SHEET_H;
  const lat = lerp(climate.north, climate.south, clamp(north, 0, 1));
  return {
    warmth: lat + (unit(fbm(seed, WARM, x, y, SLOW, lod)) - 0.5) * 0.13,
    wetness: unit(fbm(seed, RAIN_BIG, x, y, SLOW, lod)) * 0.7 + unit(fbm(seed, RAIN_SMALL, x, y, FAST, lod)) * 0.3,
  };
}

/** Metres of height that cost a tenth of warmth, and what a ridge costs at the most. */
const COLD_PER_METRE = 0.00009;
const COLD_PER_RIDGE = 0.08;

/** Colder with height and with mountains; the height is the finished one, so a range stroke cools its ground. */
export function warmthOf(base: number, height: number, ridge: number): number {
  return clamp(base - COLD_PER_METRE * (height > 0 ? height : 0) - COLD_PER_RIDGE * ridge, 0, 1);
}

/** Heights up to which the coast still brings rain. */
const COAST_REACH = 450;
const COAST_RAIN = 0.07;

/** Wetter low by the sea, as a function of the point's own finished height. */
export function wetnessOf(base: number, height: number): number {
  const low = height <= 0 ? 1 : clamp(1 - height / COAST_REACH, 0, 1);
  return clamp(base + COAST_RAIN * low, 0, 1);
}
