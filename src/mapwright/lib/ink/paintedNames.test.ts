import { describe, expect, it } from "vitest";
import { lightOps, paintedNameOps, patchNames, withoutSmall } from "@/mapwright/lib/ink/paintedNames";
import type { PlacedLabel, Rgb } from "@/mapwright/lib/ink/types";

const DAY: Rgb = [240, 230, 210];

function label(text: string, over: Partial<PlacedLabel> = {}): PlacedLabel {
  return {
    id: text,
    kind: "place",
    text,
    font: { family: "serif", size: 12 } as never,
    rgb: [60, 40, 30],
    alpha: 0.8,
    glyphs: [{ ch: text, x: 1, y: 1, cos: 1, sin: 0, scale: 1 }],
    boxes: [],
    ...over,
  };
}

describe("patchNames", () => {
  it("patches no more than its share, by turn and then as placed (bug: a busy map filled with patches again)", () => {
    const placed = ["Capital", "City", "Ford", "Realm"].map((text) => label(text));
    const turns: Record<string, number> = { Capital: 0, City: 2, Realm: 1 };
    patchNames(placed, (l) => turns[l.text] ?? null, 2);
    expect(placed.filter((l) => l.patched).map((l) => l.text)).toEqual(["Capital", "Realm"]);
  });
});

describe("the names on a painting", () => {
  it("lays patches under the chosen names only, all of them before any letter (bug: a patch washing over a name)", () => {
    const ops = paintedNameOps([label("Oak"), label("Caer", { patched: true })], DAY);
    const kinds = ops.map((op) => (op.t === "glyph" ? `${op.text}${op.halo ? " patch" : ""}` : op.t));
    expect(kinds).toEqual(["Caer patch", "Caer patch", "Oak", "Caer"]);
    expect(ops.every((op) => op.t === "glyph" && (op.halo !== undefined || op.alpha === 1))).toBe(true);
  });

  it("lights the unpatched names alone", () => {
    expect(lightOps([label("Oak"), label("Caer", { patched: true })], DAY)).toMatchObject([{ text: "Oak" }]);
  });

  it.each<[string, Rgb, Rgb, Rgb]>([
    ["deepens a pale ink on light paper", [90, 140, 180], DAY, [41, 63, 81]],
    ["keeps a red name red", [160, 50, 40], DAY, [160, 50, 40]],
    ["leaves the pale ink of a night sheet, which darkening would lose", [200, 210, 230], [30, 34, 50], [200, 210, 230]],
  ])("%s", (_, rgb, paper, written) => {
    expect(paintedNameOps([label("Mere", { rgb })], paper)).toMatchObject([{ rgb: written }]);
  });
});

describe("withoutSmall", () => {
  const placed = [label("Caer"), label("Oak", { small: true }), label("Mill", { small: true }), label("Mill")];

  it("keeps every name by default", () => {
    expect(withoutSmall(placed, true)).toEqual({ kept: placed, left: [] });
  });

  it("leaves the small ones off and says which, but not one also lettered large (bug: a printed name reported left off)", () => {
    const { kept, left } = withoutSmall(placed, false);
    expect(kept.map((l) => l.text)).toEqual(["Caer", "Mill"]);
    expect(left).toEqual(["Oak"]);
  });
});
