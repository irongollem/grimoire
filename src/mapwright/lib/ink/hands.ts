/*
 * The three hands (#1456). A hand changes the drawing, never the map: everything it may differ in is data here.
 * The monk writes with quill's pen and only stands the town up.
 */
import { INK, PAPER } from "@/mapwright/lib/ink/palette";
import type { Rgb } from "@/mapwright/lib/ink/types";
import { smoothstep } from "@/mapwright/lib/town/params";
import type { Hand } from "@/mapwright/public/ink";

export interface Pressure {
  /** Width factor `base + swing * noise`, plus `attack` fading out over the first `attackLength` units. */
  base: number;
  swing: number;
  attack: number;
  attackLength: number;
  /** From `tailFrom` of the stroke's length the width falls by up to `tail`. */
  tail: number;
  tailFrom: number;
}

export interface HandSpec {
  id: Hand;
  pen: "ruled" | "quill";
  projection: "plan" | "elevation";
  paperRgb: Rgb;
  ink: Rgb;
  inkAlpha: number;
  /** Units a vertex strays. */
  wobble: number;
  /** Metres a building or wall corner strays. */
  cornerJitter: number;
  /** Units a ruled stroke runs past its corner, [least, most]. */
  overshoot: readonly [number, number];
  pressure: Pressure | null;
  /** Noise above this leaves the stroke dry; null never does. */
  dryBreak: number | null;
  /** Chance a stroke starts with a blot. */
  blot: number;
  /** Multiplies `Sheet.weight`, hair to heavy. */
  weightScale: readonly [number, number, number, number];
  /** Offset of the drop shadow in metres, toward the south east. */
  shadow: { dx: number; dy: number; alpha: number } | null;
  roof: "shade" | "hatch" | "none";
  water: "waterlines" | "ripples";
  tree: "disc" | "cloud" | "standing";
  /** Dash lengths in metres, or dots `spacing` units apart. */
  trail: { style: "dash"; dash: readonly number[] } | { style: "dots"; spacing: number };
  wallTicks: boolean;
  /** Most a letter is turned (radians), moved off its baseline (units) and resized (fraction). */
  glyphJitter: { rotate: number; baseline: number; scale: number };
  paper: { stains: number; foxing: number; edgeBurn: number };
  /** Units the border rules run past each other. */
  borderOvershoot: number;
}

const quill: HandSpec = {
  id: "quill",
  pen: "quill",
  projection: "plan",
  paperRgb: PAPER.quill,
  ink: INK.quill,
  inkAlpha: 0.92,
  wobble: 1.3,
  cornerJitter: 0.55,
  overshoot: [0.4, 2.8],
  pressure: { base: 0.6, swing: 0.68, attack: 0.45, attackLength: 9, tail: 0.6, tailFrom: 0.86 },
  dryBreak: 0.78,
  blot: 0.28,
  weightScale: [1.15, 1.2, 1.25, 1.15],
  shadow: null,
  roof: "hatch",
  water: "ripples",
  tree: "cloud",
  trail: { style: "dots", spacing: 3.2 },
  wallTicks: true,
  glyphJitter: { rotate: 0.045, baseline: 0.6, scale: 0.08 },
  paper: { stains: 1, foxing: 70, edgeBurn: 0.2 },
  borderOvershoot: 4,
};

export const HAND_SPECS: Record<Hand, HandSpec> = {
  surveyor: {
    id: "surveyor",
    pen: "ruled",
    projection: "plan",
    paperRgb: PAPER.surveyor,
    ink: INK.surveyor,
    inkAlpha: 1,
    wobble: 0.2,
    cornerJitter: 0,
    overshoot: [0, 0],
    pressure: null,
    dryBreak: null,
    blot: 0,
    weightScale: [1, 1, 1, 1],
    shadow: { dx: 1.5, dy: 1.9, alpha: 0.2 },
    roof: "shade",
    water: "waterlines",
    tree: "disc",
    trail: { style: "dash", dash: [6.5, 2.2, 3, 2.6] },
    wallTicks: false,
    glyphJitter: { rotate: 0, baseline: 0, scale: 0 },
    paper: { stains: 0, foxing: 0, edgeBurn: 0 },
    borderOvershoot: 0,
  },
  quill,
  monk: { ...quill, id: "monk", projection: "elevation", paperRgb: PAPER.monk, ink: INK.monk, roof: "none", tree: "standing" },
};

/** Units per metre: fully city ink at `CITY_K` and under, none from `VILLAGE_K` up. */
const CITY_K = 1.2;
const VILLAGE_K = 2.6;

/**
 * How far the sheet stands at a city's height, 0 to 1: a house is then a few units across and the ink has to
 * carry the map, so roofs, walls and streets are weighted by this. It follows the framing, never the souls.
 */
export function cityness(k: number): number {
  return 1 - smoothstep(CITY_K, VILLAGE_K, k);
}
