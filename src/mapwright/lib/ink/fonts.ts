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
  title: font("Cinzel", 600, 38, { caps: true, tracking: 0.07 }),
  initial: null,
  subtitle: sans(15, 700, { caps: true, tracking: 0.12 }),
  date: serif(16.5),
  street: { trail: serif(14), lane: serif(14.5), street: serif(15.5), avenue: serif(17) },
  water: serif(20, 400, 0.28),
  landmark: serif(17, 700),
  square: serif(16),
  district: sans(15.5, 700, { caps: true, tracking: 0.28 }),
  scale: sans(14, 500),
  north: font("Cinzel", 600, 16),
  pin: sans(15, 700),
};

const hand: FontSet = {
  title: written(42),
  initial: written(54),
  subtitle: written(18),
  date: written(17),
  street: { trail: written(15), lane: written(15.5), street: written(16.5), avenue: written(17.5) },
  water: written(21, 0.25),
  landmark: written(18),
  square: written(16.5),
  district: written(18.5, 0.2),
  scale: written(16),
  north: written(20),
  pin: written(15.5),
};

export const FONTS: Record<Hand, FontSet> = {
  surveyor: print,
  quill: hand,
  monk: { ...hand, initial: font("UnifrakturCook", 700, 56) },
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
