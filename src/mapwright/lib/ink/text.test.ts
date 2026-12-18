import { describe, expect, it } from "vitest";
import { scriptsMissing, createFontLoader } from "@/mapwright/lib/ink/fontFiles";
import { FONTS } from "@/mapwright/lib/ink/fonts";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { firstGrapheme, graphemes, needsWholeRun } from "@/mapwright/lib/ink/text";
import { letter } from "@/mapwright/lib/ink/textPath";

const font = { ...FONTS.quill.street.street, tracking: 0 };

describe("splitting a name", () => {
  it("keeps an accent, an emoji sequence and a flag whole", () => {
    // Bug: slice(0, 1) cut "e" + combining acute (and a ZWJ family) in half.
    expect(firstGrapheme("e\u0301cole")).toBe("e\u0301");
    expect(graphemes("a👨‍👩‍👧b")).toEqual(["a", "👨‍👩‍👧", "b"]);
    expect(graphemes("x🇳🇱y")).toEqual(["x", "🇳🇱", "y"]);
    expect(letter("e\u0301a", font, fakeMeasurer).chars).toEqual(["e\u0301", "a"]);
  });

  it("lays a joining or right to left name as whole words, in reading order along the path", () => {
    // Bug: one glyph per code point, so Arabic letters lost their joining forms.
    const arabic = "مدينة الظل";
    expect(needsWholeRun(arabic)).toBe(true);
    const lettered = letter(arabic, font, fakeMeasurer);
    expect(lettered.chars).toEqual(["الظل", "مدينة "]);
    expect(lettered.text).toBe(arabic);
    expect(letter("Mill Street", font, fakeMeasurer).chars).toHaveLength(11);
    expect(letter("गाँव", font, fakeMeasurer).chars).toEqual(["गाँव"]);
  });
});

describe("names the loaded faces cannot draw", () => {
  it("reports the script, and nothing for Latin with accents", () => {
    // Bug: fontsMissing stayed empty for a Cyrillic or CJK name, which fell back unreported.
    expect(scriptsMissing(["Привет", "東京", "Ærø é ł"])).toEqual(["Cyrillic script", "Han script"]);
    expect(scriptsMissing(["Mill Street"])).toEqual([]);
  });

  it("carries them in the loader's result after the failed families", async () => {
    const result = await createFontLoader(async () => {})("quill", "human", ["Δελφοί"]);
    expect(result).toEqual(["Greek script"]);
  });
});
