/*
 * The files of the faces the hands letter in (#1456), loaded into whichever font set draws: the worker's own,
 * or the document's where there is no worker. A face is fetched once, when a hand first needs it.
 */
import alegreya400 from "@fontsource/alegreya/files/alegreya-latin-400-italic.woff2?url";
import alegreya400x from "@fontsource/alegreya/files/alegreya-latin-ext-400-italic.woff2?url";
import alegreyaRoman500 from "@fontsource/alegreya/files/alegreya-latin-500-normal.woff2?url";
import alegreyaRoman500x from "@fontsource/alegreya/files/alegreya-latin-ext-500-normal.woff2?url";
import alegreyaRoman700 from "@fontsource/alegreya/files/alegreya-latin-700-normal.woff2?url";
import alegreyaRoman700x from "@fontsource/alegreya/files/alegreya-latin-ext-700-normal.woff2?url";
import alegreya700 from "@fontsource/alegreya/files/alegreya-latin-700-italic.woff2?url";
import alegreya700x from "@fontsource/alegreya/files/alegreya-latin-ext-700-italic.woff2?url";
import sans500 from "@fontsource/alegreya-sans/files/alegreya-sans-latin-500-normal.woff2?url";
import sans500x from "@fontsource/alegreya-sans/files/alegreya-sans-latin-ext-500-normal.woff2?url";
import sans700 from "@fontsource/alegreya-sans/files/alegreya-sans-latin-700-normal.woff2?url";
import sans700x from "@fontsource/alegreya-sans/files/alegreya-sans-latin-ext-700-normal.woff2?url";
import cinzel600 from "@fontsource/cinzel/files/cinzel-latin-600-normal.woff2?url";
import cinzel600x from "@fontsource/cinzel/files/cinzel-latin-ext-600-normal.woff2?url";
import cinzel800 from "@fontsource/cinzel/files/cinzel-latin-800-normal.woff2?url";
import cinzel800x from "@fontsource/cinzel/files/cinzel-latin-ext-800-normal.woff2?url";
import cormorant500i from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff2?url";
import cormorant500ix from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-ext-500-italic.woff2?url";
import cormorant600 from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2?url";
import cormorant600x from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-ext-600-normal.woff2?url";
import fondamento400 from "@fontsource/fondamento/files/fondamento-latin-400-normal.woff2?url";
import fondamento400x from "@fontsource/fondamento/files/fondamento-latin-ext-400-normal.woff2?url";
import fraktur700 from "@fontsource/unifrakturcook/files/unifrakturcook-latin-700-normal.woff2?url";
import { fontsFor } from "@/mapwright/lib/ink/fonts";
import { parseRanges, uncoveredScripts } from "@/mapwright/lib/ink/text";
import type { FontSpec } from "@/mapwright/lib/ink/types";
import type { Culture, Hand } from "@/mapwright/public/ink";

/** The ranges of the packages' own CSS, so a name in one script never fetches the other's file. */
export const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
export const LATIN_EXT =
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

export interface Face {
  family: string;
  weight: number;
  style: FontSpec["style"];
  url: string;
  unicodeRange: string;
}

function faces(family: string, weight: number, style: Face["style"], latin: string, ext?: string): Face[] {
  const face = (url: string, unicodeRange: string): Face => ({ family, weight, style, url, unicodeRange });
  return ext ? [face(latin, LATIN), face(ext, LATIN_EXT)] : [face(latin, LATIN)];
}

export const FACES: readonly Face[] = [
  ...faces("Alegreya", 400, "italic", alegreya400, alegreya400x),
  ...faces("Alegreya", 700, "italic", alegreya700, alegreya700x),
  ...faces("Alegreya Sans", 500, "normal", sans500, sans500x),
  ...faces("Alegreya Sans", 700, "normal", sans700, sans700x),
  ...faces("Cinzel", 600, "normal", cinzel600, cinzel600x),
  ...faces("Fondamento", 400, "normal", fondamento400, fondamento400x),
  ...faces("UnifrakturCook", 700, "normal", fraktur700),
  // The builders' cultures (#1456): Cinzel's heavy cut for the dwarves, Cormorant Garamond for the elves,
  // Alegreya upright for the halflings. Each is a weight of a package the app already ships.
  ...faces("Cinzel", 800, "normal", cinzel800, cinzel800x),
  ...faces("Cormorant Garamond", 600, "normal", cormorant600, cormorant600x),
  ...faces("Cormorant Garamond", 500, "italic", cormorant500i, cormorant500ix),
  ...faces("Alegreya", 500, "normal", alegreyaRoman500, alegreyaRoman500x),
  ...faces("Alegreya", 700, "normal", alegreyaRoman700, alegreyaRoman700x),
];

/** The faces a hand's roles are set in. */
export function facesFor(hand: Hand, culture: Culture): Face[] {
  const specs: FontSpec[] = Object.values(fontsFor(hand, culture)).flatMap((role) => {
    if (!role || typeof role === "string") return [];
    return "family" in role ? [role as FontSpec] : Object.values(role as Record<string, FontSpec>);
  });
  return FACES.filter((face) =>
    specs.some((s) => s.family === face.family && s.weight === face.weight && s.style === face.style),
  );
}

/** Loads one face into the set that draws. */
export type AddFace = (face: Face) => Promise<void>;

export async function addToFontSet(face: Face): Promise<void> {
  const global = globalThis as unknown as { fonts?: FontFaceSet };
  const set = global.fonts ?? document.fonts;
  const made = new FontFace(face.family, `url(${face.url})`, {
    weight: `${face.weight}`,
    style: face.style,
    unicodeRange: face.unicodeRange,
  });
  set.add(await made.load());
}

const COVERED = [...parseRanges(LATIN), ...parseRanges(LATIN_EXT)];

/** The scripts in `texts` that no loaded face draws (the browser's own fallback font does), as "<Script> script". */
export function scriptsMissing(texts: readonly string[]): string[] {
  return uncoveredScripts(texts, COVERED).map((script) => `${script} script`);
}

/**
 * A loader that remembers what it has. It resolves to the families that fell back to Georgia, then the scripts
 * of `texts` (the names to be lettered) that no loaded face can draw.
 */
export function createFontLoader(add: AddFace = addToFontSet): (hand: Hand, culture: Culture, texts?: readonly string[]) => Promise<string[]> {
  const loaded = new Map<string, Promise<void>>();
  return async (hand, culture, texts = []) => {
    const missing = new Set<string>();
    await Promise.all(
      facesFor(hand, culture).map(async (face) => {
        let load = loaded.get(face.url);
        if (!load) {
          load = add(face);
          loaded.set(face.url, load);
        }
        try {
          await load;
        } catch {
          // Forgotten, so the next drawing tries again.
          loaded.delete(face.url);
          missing.add(face.family);
        }
      }),
    );
    return [...[...missing].sort(), ...scriptsMissing(texts)];
  };
}
