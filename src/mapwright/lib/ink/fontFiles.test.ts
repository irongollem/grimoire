import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createFontLoader, FACES, facesFor, LATIN, LATIN_EXT, type Face } from "@/mapwright/lib/ink/fontFiles";
import { fontsFor } from "@/mapwright/lib/ink/fonts";
import { CULTURES, HANDS } from "@/mapwright/public/ink";

const packages = join(import.meta.dirname, "../../../../node_modules/@fontsource");

describe("the renderer's faces", () => {
  it("declare the range their package declares for that file", () => {
    // Bug: a range that drifts from the file, so accented names fall back to another face.
    for (const face of FACES) {
      const slug = face.family.toLowerCase().replace(" ", "-");
      const css = readFileSync(join(packages, slug, `${face.weight}${face.style === "italic" ? "-italic" : ""}.css`), "utf8");
      const subset = face.unicodeRange === LATIN_EXT ? "latin-ext" : "latin";
      const file = `${slug}-${subset}-${face.weight}-${face.style}.woff2`;
      expect(face.url).toContain(file);
      const block = css.split("@font-face").find((part) => part.includes(`/${file})`));
      expect(block).toContain(`unicode-range: ${face.unicodeRange};`);
    }
    expect(FACES.filter((f) => f.unicodeRange === LATIN)).toHaveLength(12);
  });

  it("cover every face a hand is lettered in", () => {
    // Bug: a role set in a weight that is never loaded, measured and drawn in Georgia.
    const families = (hand: (typeof HANDS)[number]) =>
      [...new Set(facesFor(hand, "human").map((f) => `${f.family} ${f.weight}`))].sort();
    expect(families("surveyor")).toEqual([
      "Alegreya 400",
      "Alegreya 700",
      "Alegreya Sans 500",
      "Alegreya Sans 700",
      "Cinzel 600",
    ]);
    expect(families("quill")).toEqual(["Fondamento 400"]);
    expect(families("monk")).toEqual(["Fondamento 400", "UnifrakturCook 700"]);
  });

  it("cover every face a culture's lettering is set in, and only those", () => {
    // Bug: a culture's role set in a weight no file loads (measured and drawn in Georgia), or a set that loads
    // every face of every culture, or a human hand that grows a face it never uses.
    for (const culture of CULTURES) {
      for (const hand of HANDS) {
        const set = fontsFor(hand, culture);
        const specs = [set.title, set.initial, set.subtitle, set.date, ...Object.values(set.street), set.water, set.landmark, set.square, set.district, set.scale, set.north, set.pin].flatMap((s) => (s ? [s] : []));
        const loaded = facesFor(hand, culture);
        for (const spec of specs) {
          expect(loaded.some((f) => f.family === spec.family && f.weight === spec.weight && f.style === spec.style && f.unicodeRange === LATIN)).toBe(true);
        }
        for (const face of loaded) {
          expect(specs.some((s) => s.family === face.family && s.weight === face.weight && s.style === face.style)).toBe(true);
        }
      }
    }
    expect([...new Set(facesFor("quill", "elven").map((f) => `${f.family} ${f.weight} ${f.style}`))].sort()).toEqual([
      "Cormorant Garamond 500 italic",
      "Cormorant Garamond 600 normal",
    ]);
  });

  it("are fetched once, and a failed one is named and tried again", async () => {
    // Bug: every drawing refetching its fonts, or one failure remembered for good.
    let failing = true;
    const add = vi.fn(async (face: Face) => {
      if (failing && face.family === "UnifrakturCook") throw new Error("offline");
    });
    const load = createFontLoader(add);
    expect(await load("monk", "human")).toEqual(["UnifrakturCook"]);
    failing = false;
    expect(await load("monk", "human")).toEqual([]);
    expect(await load("monk", "human")).toEqual([]);
    expect(add).toHaveBeenCalledTimes(facesFor("monk", "human").length + 1);
  });
});
