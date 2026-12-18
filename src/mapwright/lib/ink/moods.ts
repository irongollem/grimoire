/*
 * The mood of a drawing (#1456, design 12): the light it is drawn in, the season and what the water is. Like
 * the paint it changes colour and the few marks that colour needs (lit windows, lamps, snow, bare trees, ice
 * cracks, the glow of lava) and never the map: every file that draws reads its colours from the `MoodSpec` made
 * here, and nothing else says "night" or "winter". The default mood is the drawing before moods existed: its
 * spec hands back the sheet's own hand and `PIGMENTS` themselves, so every op is the one it always was.
 */
import { GREEN_INK, INK, mix, PIGMENTS, WATER_INK } from "@/mapwright/lib/ink/palette";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import type { Pigment, Rgb } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD, type Light, type Mood, type Season } from "@/mapwright/public/ink";

/** In spring a crown whose roll (0..1) is above this is in blossom: about two in five. */
export const BLOSSOM_FROM = 0.6;

export type PlainPigment = Exclude<Pigment, "paper">;

/** The sheet at night, and the warm parchment its linework turns into. */
const NIGHT_PAPER: Rgb = [38, 44, 62];
const NIGHT_INK: Rgb = [222, 210, 184];
/** What stays darkest on a night sheet: shade fills, the paint's pooled rims, drop shadows. */
const NIGHT_DEEP: Rgb = [12, 14, 26];
/** The low sun: amber on everything it reaches, the paper most of all. */
const DUSK_SUN: Rgb = [250, 168, 88];
const DUSK_PAPER: Rgb = [248, 200, 138];
/** Greens at golden hour go olive-gold. */
const DUSK_OLIVE: Rgb = [196, 166, 78];
/** The warm yellow-orange of a lit window and of a lamp. */
export const LIT_WINDOW: Rgb = [255, 205, 110];
/** A lamp is a little redder than a window, a flame and not a room. */
export const LIT_LAMP: Rgb = [255, 186, 92];

const ICE: Rgb = [226, 240, 248];
const LAVA: Rgb = [226, 96, 32];
const LAVA_BANK: Rgb = [52, 16, 10];
const SNOW: Rgb = [236, 241, 247];
const SNOW_GROUND: Rgb = [222, 230, 240];
const NIGHT_SNOW: Rgb = [176, 190, 214];
const NIGHT_SNOW_GROUND: Rgb = [118, 134, 164];

/** What a mood leaves of the light on a sheet: the share of houses with a lit window and of lamps kept. */
const LIT: Record<Light, MoodSpec["lit"]> = {
  day: { windows: 0, lamps: 0, glow: 0, window: LIT_WINDOW, lamp: LIT_LAMP, size: 1 },
  // On the amber paper of dusk a pale flame vanishes, so the first lights are a deeper orange and a little larger.
  dusk: { windows: 0.3, lamps: 0.5, glow: 1.4, window: [240, 112, 20], lamp: [228, 88, 16], size: 1.9 },
  night: { windows: 0.55, lamps: 1, glow: 1, window: LIT_WINDOW, lamp: LIT_LAMP, size: 1 },
};

export interface Glow {
  rgb: Rgb;
  /** Strokes along the water, widest first: width as a share of the water's own width plus `reach` metres. */
  bands: readonly { reach: number; alpha: number }[];
}

export interface GroundTones {
  lush: Rgb;
  waterside: Rgb;
  bloomEdge: Rgb;
  /** The water's colour running into its banks. */
  bleed: Rgb;
  stain: Rgb;
  burn: Rgb;
  grain: Rgb;
  granule: Rgb;
}

export interface MoodSpec {
  mood: Mood;
  /** The hand with the mood's paper and ink. For the default mood it is the very object it was made from. */
  hand: HandSpec;
  /** The colour a wash of this pigment is laid in. `paper` is the hand's own. */
  pigment(pigment: PlainPigment): Rgb;
  greenInk: Rgb;
  waterInk: Rgb;
  /** The dotted or dashed trail across the country. */
  trailInk: Rgb;
  /** Ink of lettering that is not the hand's: water names and rubric. */
  tones: { water: Rgb; rubric: Rgb; hot: Rgb };
  /** The darkest mark of the sheet: pooled rims and shade fills darken with it, where the hand's own ink may be pale. */
  deep: Rgb;
  ground: GroundTones;
  /** 0 to 1: how much of the ground lies under snow. */
  snow: number;
  snowTone: Rgb;
  /** Houses with a lit window, lamps kept, and how far a light's glow reaches, each 0 to 1; the colour of each light and the size of its mark as a multiple. */
  lit: { windows: number; lamps: number; glow: number; window: Rgb; lamp: Rgb; size: number };
  /** Trees without crowns. */
  bare: boolean;
  /** The pale of a river's or lake's frozen margin in winter: frost-white at night. */
  frost: Rgb;
  /** The ink of an ice crack: dark against pale ice by day, frost-white on the dark ice of night. */
  crack: Rgb;
  /** The ink of a bank, where the water makes it its own (lava's black-red); absent is the hand's. */
  bankInk?: Rgb;
  /** The glow lava gives the ground round it. */
  glow?: Glow;
  /** What roofs of this pigment are washed with: under snow every roof is white. */
  roof(pigment: Pigment): Pigment;
  /** The share of a sheet's ink that shades roofs, as the season leaves it (a white roof has less to shade). */
  shade: number;
}

const BY_NAME: readonly Pigment[] = ["roof", "earth", "straw", "stone", "rubric"];

const scale = (c: Rgb, f: number): Rgb => [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)];

/** The season's colours for the ground's greens: the pigment, the meadow and the waterside. */
export function greened(season: Season, c: Rgb): Rgb {
  if (season === "spring") return mix(c, [172, 216, 92], 0.62);
  if (season === "autumn") return mix(c, [196, 146, 74], 0.72);
  if (season === "winter") return mix(c, [214, 222, 218], 0.78);
  return c;
}

function seasoned(season: Season, name: PlainPigment): Rgb {
  const base = PIGMENTS[name];
  if (season === "summer") return base;
  if (name === "green") return greened(season, base);
  if (season === "spring") return name === "straw" ? mix(base, [208, 224, 116], 0.55) : base;
  if (season === "autumn") {
    if (name === "straw") return mix(base, [216, 168, 88], 0.5);
    return name === "earth" ? mix(base, [206, 160, 108], 0.3) : base;
  }
  if (name === "straw") return mix(base, [222, 224, 224], 0.7);
  if (name === "earth") return mix(base, [228, 224, 216], 0.6);
  if (name === "stone") return mix(base, [232, 235, 240], 0.5);
  if (name === "roof") return mix(base, SNOW, 0.8);
  return base;
}

export function graded(light: Light, c: Rgb): Rgb {
  if (light === "dusk") return scale(mix(c, DUSK_SUN, 0.3), 0.97);
  if (light === "night") return mix(scale(c, 0.5), NIGHT_PAPER, 0.35);
  return c;
}

function pigmentOf(mood: Mood, name: PlainPigment): Rgb {
  const { light, season, water } = mood;
  if (name === "water" && water === "lava") return LAVA;
  if (name === "shadow") return light === "night" ? NIGHT_DEEP : graded(light, PIGMENTS.shadow);
  if (name === "water" && water === "ice") return light === "night" ? [128, 158, 188] : graded(light, ICE);
  // Snow is what a night is lit by: it keeps the light, cold and blue, where the other pigments go dark.
  if (name === "snow") return light === "night" ? NIGHT_SNOW : graded(light, SNOW);
  const seasonal = seasoned(season, name);
  if (light === "dusk" && (name === "green" || name === "roof")) return graded(light, mix(seasonal, name === "green" ? DUSK_OLIVE : [214, 112, 60], 0.3));
  return graded(light, seasonal);
}

function handOf(hand: HandSpec, light: Light): HandSpec {
  if (light === "day") return hand;
  if (light === "dusk") {
    const { shadow } = hand;
    return {
      ...hand,
      paperRgb: mix(hand.paperRgb, DUSK_PAPER, 0.55),
      ink: mix(hand.ink, [74, 34, 24], 0.3),
      // The sun is low: a shadow lies longer and darker.
      shadow: shadow ? { dx: shadow.dx * 2.2, dy: shadow.dy * 1.7, alpha: shadow.alpha * 1.6 } : null,
    };
  }
  return { ...hand, paperRgb: NIGHT_PAPER, ink: NIGHT_INK };
}

function waterInkOf(mood: Mood): Rgb {
  const { light, water } = mood;
  if (water === "lava") return [74, 22, 12];
  if (water === "ice") return light === "night" ? [190, 220, 238] : [70, 118, 156];
  if (light === "night") return [128, 168, 186];
  return light === "dusk" ? graded(light, WATER_INK) : WATER_INK;
}

/** The red of every accent: the day's dark red, warmed by the low sun, and at night a rose that reads on dark paper. */
function rubricOf(light: Light): Rgb {
  if (light === "night") return [236, 132, 104];
  return light === "dusk" ? mix(PIGMENTS.rubric, [182, 58, 34], 0.4) : PIGMENTS.rubric;
}

/** A pin that is hot, a brighter red than the rubric. */
const HOT_PIN: Rgb = [178, 58, 44];
function hotOf(light: Light): Rgb {
  if (light === "night") return [255, 112, 84];
  return light === "dusk" ? mix(HOT_PIN, [214, 70, 38], 0.4) : HOT_PIN;
}

function waterNameOf(mood: Mood): Rgb {
  const { light, water } = mood;
  if (water === "lava") return light === "night" ? [255, 170, 90] : [58, 14, 8];
  if (water === "ice") return light === "night" ? [178, 212, 232] : [70, 112, 148];
  if (light === "night") return [150, 190, 205];
  return light === "dusk" ? graded(light, WATER_INK) : WATER_INK;
}

function greenInkOf(mood: Mood): Rgb {
  const { light, season } = mood;
  const base: Rgb =
    season === "autumn" ? [88, 64, 30] : season === "winter" ? [92, 98, 92] : season === "spring" ? [50, 68, 34] : GREEN_INK;
  if (light === "night") return mix(base, [190, 200, 160], 0.6);
  return light === "dusk" ? graded(light, base) : base;
}

/** The lava's glow: wide, faint bands that add up to a halo, where the paint has none. Stronger as the light goes. */
function glowOf(light: Light): Glow {
  const up = light === "night" ? 2.1 : light === "dusk" ? 1.7 : 1.5;
  return {
    rgb: [255, 128, 40],
    bands: [
      { reach: 34, alpha: 0.03 * up },
      { reach: 24, alpha: 0.04 * up },
      { reach: 15, alpha: 0.06 * up },
      { reach: 8, alpha: 0.09 * up },
      { reach: 3, alpha: 0.13 * up },
    ],
  };
}

function groundOf(mood: Mood, pigment: (name: PlainPigment) => Rgb): GroundTones {
  const { light, season, water } = mood;
  const dark = (c: Rgb): Rgb => (light === "night" ? NIGHT_DEEP : c);
  const inked = (c: Rgb): Rgb => (light === "night" ? mix(NIGHT_DEEP, c, 0.1) : c);
  const green = (c: Rgb) => graded(light, light === "dusk" ? mix(greened(season, c), DUSK_OLIVE, 0.3) : greened(season, c));
  return {
    lush: green([168, 186, 120]),
    waterside: green([146, 178, 122]),
    bloomEdge: mix(pigment("green"), dark(INK.surveyor), 0.4),
    bleed:
      water === "lava" ? [240, 112, 36] : water === "ice" ? graded(light, [150, 190, 204]) : graded(light, [92, 140, 146]),
    stain: inked(mix(pigment("earth"), dark(INK.quill), 0.4)),
    burn: light === "night" ? NIGHT_DEEP : mix(pigment("roof"), INK.quill, 0.5),
    grain: light === "night" ? [200, 190, 170] : mix(INK.quill, pigment("roof"), 0.15),
    granule: light === "night" ? [16, 18, 32] : graded(light, [70, 62, 40]),
  };
}

function build(mood: Mood, hand: HandSpec): MoodSpec {
  const { light, season, water } = mood;
  const moodied = handOf(hand, light);
  const pigment = (name: PlainPigment): Rgb => pigmentOf(mood, name);
  const winter = season === "winter";
  return {
    mood,
    hand: moodied,
    pigment,
    greenInk: greenInkOf(mood),
    trailInk: light === "night" ? [168, 136, 98] : graded(light, [86, 58, 34]),
    waterInk: waterInkOf(mood),
    tones: {
      water: waterNameOf(mood),
      rubric: rubricOf(light),
      hot: hotOf(light),
    },
    deep: light === "night" ? NIGHT_DEEP : moodied.ink,
    ground: groundOf(mood, pigment),
    frost: light === "night" ? [226, 238, 250] : [196, 224, 242],
    crack: light === "night" ? [236, 248, 255] : [38, 78, 116],
    snow: winter ? 0.72 : 0,
    snowTone: light === "night" ? NIGHT_SNOW_GROUND : graded(light, SNOW_GROUND),
    lit: LIT[light],
    bare: winter,
    bankInk: water === "lava" ? LAVA_BANK : undefined,
    glow: water === "lava" ? glowOf(light) : undefined,
    roof: (name) => (winter && BY_NAME.includes(name) ? "snow" : name),
    shade: winter ? 0.6 : 1,
  };
}

/** What the default mood draws: the colours as they were before moods, the hand itself. */
function plain(hand: HandSpec): MoodSpec {
  const ground: GroundTones = {
    lush: [168, 186, 120],
    waterside: [146, 178, 122],
    bloomEdge: mix(PIGMENTS.green, INK.surveyor, 0.4),
    bleed: [92, 140, 146],
    stain: mix(PIGMENTS.earth, INK.quill, 0.4),
    burn: mix(PIGMENTS.roof, INK.quill, 0.5),
    grain: mix(INK.quill, PIGMENTS.roof, 0.15),
    granule: [70, 62, 40],
  };
  return {
    mood: DEFAULT_MOOD,
    hand,
    pigment: (name) => PIGMENTS[name],
    greenInk: GREEN_INK,
    trailInk: [86, 58, 34],
    waterInk: WATER_INK,
    tones: { water: WATER_INK, rubric: PIGMENTS.rubric, hot: HOT_PIN },
    deep: hand.ink,
    ground,
    frost: [196, 224, 242],
    crack: WATER_INK,
    snow: 0,
    snowTone: SNOW_GROUND,
    lit: LIT.day,
    bare: false,
    roof: (name) => name,
    shade: 1,
  };
}

const made = new WeakMap<HandSpec, Map<string, MoodSpec>>();

function isDefault(mood: Mood): boolean {
  return mood.light === DEFAULT_MOOD.light && mood.season === DEFAULT_MOOD.season && mood.water === DEFAULT_MOOD.water;
}

/** The spec of a mood for a hand; one object per pair, so a caller may hold it. */
export function moodSpec(mood: Mood, hand: HandSpec): MoodSpec {
  let byMood = made.get(hand);
  if (!byMood) {
    byMood = new Map();
    made.set(hand, byMood);
  }
  const key = `${mood.light}/${mood.season}/${mood.water}`;
  let spec = byMood.get(key);
  if (!spec) {
    spec = isDefault(mood) ? plain(hand) : build(mood, hand);
    byMood.set(key, spec);
  }
  return spec;
}
