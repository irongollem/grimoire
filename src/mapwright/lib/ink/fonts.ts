/*
 * What each role on the sheet is lettered in (#1456). Print is the surveyor's voice, a written hand the quill's
 * and the monk's. Sizes and tracking are sheet units. The files are loaded elsewhere; the family names here are
 * the ones they are registered under.
 */
import type { FontSpec } from "@/mapwright/lib/ink/types";
import type { Hand } from "@/mapwright/public/ink";
import type { RoadClass } from "@/mapwright/public/town";

export interface FontSet {
  title: FontSpec;
  /** A larger first letter of the title; null where the title has none. */
  initial: FontSpec | null;
  subtitle: FontSpec;
  date: FontSpec;
  /** A street is named Track, Lane, Street or Way by its class. */
  street: Record<RoadClass, FontSpec>;
  water: FontSpec;
  landmark: FontSpec;
  square: FontSpec;
  district: FontSpec;
  scale: FontSpec;
  north: FontSpec;
  pin: FontSpec;
}

interface Options {
  italic?: boolean;
  caps?: boolean;
  /** Ems. */
  tracking?: number;
}

function font(family: string, weight: number, size: number, options: Options = {}): FontSpec {
  return {
    family,
    weight,
    size,
    style: options.italic ? "italic" : "normal",
    tracking: (options.tracking ?? 0) * size,
    caps: options.caps ?? false,
  };
}

const serif = (size: number, weight = 400, tracking = 0) =>
  font("Alegreya", weight, size, { italic: true, tracking });
const sans = (size: number, weight: number, options: Options = {}) => font("Alegreya Sans", weight, size, options);
/** One weight and no italic: never ask the browser to fake either. */
const written = (size: number, tracking = 0) => font("Fondamento", 400, size, { tracking });

const print: FontSet = {
  title: font("Cinzel", 600, 25, { caps: true, tracking: 0.08 }),
  initial: null,
  subtitle: sans(10, 700, { caps: true, tracking: 0.12 }),
  date: serif(12),
  street: { trail: serif(11), lane: serif(11.5), street: serif(12), avenue: serif(13) },
  water: serif(15, 400, 0.28),
  landmark: serif(12.5, 700),
  square: serif(12),
  district: sans(10, 500, { caps: true, tracking: 0.3 }),
  scale: sans(10, 500),
  north: font("Cinzel", 600, 11),
  pin: sans(12, 700),
};

const hand: FontSet = {
  title: written(30),
  initial: written(38),
  subtitle: written(13.5),
  date: written(13.5),
  street: { trail: written(12), lane: written(12.5), street: written(13), avenue: written(13.5) },
  water: written(16.5, 0.25),
  landmark: written(14),
  square: written(12.5),
  district: written(12.5, 0.22),
  scale: written(12),
  north: written(15),
  pin: written(12.5),
};

export const FONTS: Record<Hand, FontSet> = {
  surveyor: print,
  quill: hand,
  monk: { ...hand, initial: font("UnifrakturCook", 700, 40) },
};

/*
 * Cap height over the em, from each file's OS/2 table; UnifrakturCook's table is wrong (0.24), so its is the
 * height of its H.
 */
const CAP_HEIGHTS: Record<string, number> = {
  Cinzel: 0.7,
  Alegreya: 0.636,
  "Alegreya Sans": 0.642,
  Fondamento: 0.703,
  UnifrakturCook: 0.75,
};

/** Units. */
export function capHeight(spec: FontSpec): number {
  return spec.size * (CAP_HEIGHTS[spec.family] ?? 0.7);
}
