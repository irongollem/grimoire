/*
 * What each role on the sheet is lettered in (#1456). Print is the surveyor's voice, a written hand the quill's
 * and the monk's. Sizes and tracking are sheet units. The files are loaded elsewhere; the family names here are
 * the ones they are registered under.
 */
import type { FontSpec } from "@/mapwright/lib/ink/types";
import type { Culture, Hand } from "@/mapwright/public/ink";
import type { RoadClass } from "@/mapwright/public/town";

export interface FontSet {
  /** Whose lettering this is: the furniture draws the culture's frame, compass and scale bar from it. */
  culture: Culture;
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
  culture: "human",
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
  culture: "human",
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
 * The builders' lettering (#1456). Each culture is one voice in every hand: the surveyor sets it as print (a title
 * in capitals, a heading for the subtitle) and the quill and the monk as writing (a drop capital, a sentence).
 * Only faces the app already bundles; the monk keeps its own drop capital where the culture has no better.
 */
const sized = (family: string, weight: number, size: number, options: Options = {}) => font(family, weight, size, options);

/** Angular and cut: Cinzel in two weights, wide-set; the lowercase is its own small capitals. */
function dwarven(written: boolean): FontSet {
  const cut = (size: number, weight = 600, tracking = 0.06) => sized("Cinzel", weight, size, { tracking });
  return {
    culture: "dwarven",
    title: sized("Cinzel", 800, written ? 38 : 36, { caps: true, tracking: 0.12 }),
    initial: written ? cut(56, 800, 0) : null,
    subtitle: written ? cut(16, 600, 0.1) : sized("Cinzel", 600, 14, { caps: true, tracking: 0.2 }),
    date: cut(written ? 15 : 14.5, 600, 0.05),
    street: { trail: cut(11.5, 600, 0), lane: cut(12, 600, 0), street: cut(13, 600, 0.02), avenue: cut(15, 600, 0.03) },
    water: cut(17, 600, 0.3),
    landmark: cut(15.5, 800, 0.04),
    square: cut(14.5),
    district: sized("Cinzel", 800, 13.5, { caps: true, tracking: 0.16 }),
    scale: cut(12.5, 600, 0.04),
    north: cut(21, 800, 0),
    pin: cut(13.5, 800, 0.04),
  };
}

/** Tall and thin: Cormorant Garamond, small capitals wide-set and an italic that leans like a stem in wind. */
function elven(written: boolean): FontSet {
  const family = "Cormorant Garamond";
  const flow = (size: number, tracking = 0.02) => sized(family, 600, size, { italic: true, tracking });
  return {
    culture: "elven",
    title: sized(family, 600, written ? 42 : 40, { caps: true, tracking: 0.24 }),
    initial: written ? sized(family, 600, 66, { italic: true }) : null,
    subtitle: written ? flow(20, 0.04) : sized(family, 600, 14.5, { caps: true, tracking: 0.24 }),
    date: flow(18.5),
    street: { trail: flow(16), lane: flow(16.5), street: flow(18), avenue: flow(20) },
    water: flow(23, 0.34),
    landmark: sized(family, 600, 19, { tracking: 0.02 }),
    square: flow(18),
    district: sized(family, 600, 14.5, { caps: true, tracking: 0.2 }),
    scale: flow(16.5, 0.03),
    north: sized(family, 600, 23),
    pin: sized(family, 600, 16.5),
  };
}

/** Round and friendly: Alegreya upright, in two weights. */
function halfling(written: boolean): FontSet {
  const family = "Alegreya";
  const warm = (size: number, weight = 500, tracking = 0.01) => sized(family, weight, size, { tracking });
  return {
    culture: "halfling",
    title: sized(family, 700, written ? 42 : 40, { tracking: 0.02 }),
    initial: written ? sized(family, 700, 64) : null,
    subtitle: warm(written ? 18 : 16.5),
    date: sized(family, 400, 17, { italic: true }),
    street: { trail: warm(15), lane: warm(15.5), street: warm(16.5), avenue: warm(18) },
    water: sized(family, 400, 21, { italic: true, tracking: 0.22 }),
    landmark: warm(17.5, 700),
    square: warm(16.5),
    district: sized(family, 700, 14.5, { caps: true, tracking: 0.1 }),
    scale: warm(15),
    north: warm(21, 700, 0),
    pin: warm(15, 700, 0),
  };
}

const MAKERS: Record<Exclude<Culture, "human">, (written: boolean) => FontSet> = { dwarven, elven, halfling };

/** The set of every non-human culture in each hand, made once. */
const CULTURE_FONTS: Record<Exclude<Culture, "human">, Record<Hand, FontSet>> = {
  dwarven: culturesOf("dwarven", font("UnifrakturCook", 700, 56)),
  elven: culturesOf("elven", null),
  halfling: culturesOf("halfling", null),
};

function culturesOf(culture: Exclude<Culture, "human">, monkInitial: FontSpec | null): Record<Hand, FontSet> {
  const written = MAKERS[culture](true);
  return {
    surveyor: MAKERS[culture](false),
    quill: written,
    monk: monkInitial ? { ...written, initial: monkInitial } : written,
  };
}

/**
 * The size a district name's search for room steps by. Human steps by its own; a culture sets its capitals
 * smaller, and stepping by that would look less far for room than the human name does, so a culture's name could
 * be dropped where the human one is kept (seed 7, 2,800 souls, "Old Town"). It steps by the human size of its hand.
 */
export function districtStep(fonts: FontSet): number {
  if (fonts.culture === "human") return fonts.district.size;
  return fonts.initial ? FONTS.quill.district.size : FONTS.surveyor.district.size;
}

/**
 * The faces a hand and a culture letter in. Human is the hand's own set, as before cultures existed.
 */
export function fontsFor(hand: Hand, culture: Culture): FontSet {
  return culture === "human" ? FONTS[hand] : CULTURE_FONTS[culture][hand];
}

/*
 * Cap height over the em, from each file's OS/2 table; UnifrakturCook's table is wrong (0.24), so its is the
 * height of its H. The three families the cultures add were measured as the height of H in their woff files
 * (fontTools): Cinzel 0.700 in 600 and 800, Cormorant Garamond 0.625 in 500 and 600, Alegreya 0.647 to 0.649.
 */
const CAP_HEIGHTS: Record<string, number> = {
  Cinzel: 0.7,
  Alegreya: 0.636,
  "Alegreya Sans": 0.642,
  Fondamento: 0.703,
  "Cormorant Garamond": 0.625,
  UnifrakturCook: 0.75,
};

/** Units. */
export function capHeight(spec: FontSpec): number {
  return spec.size * (CAP_HEIGHTS[spec.family] ?? 0.7);
}
