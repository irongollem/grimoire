import { describe, expect, it } from "vitest";
import { FONTS } from "@/mapwright/lib/ink/fonts";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { HANDS, PAINTS } from "@/mapwright/public/ink";

describe("hands and paints", () => {
  it("files every spec under its own name", () => {
    // Bug: a spec copied from a sibling keeps its id, and whatever switches on the id draws the sibling.
    expect(HANDS.map((hand) => HAND_SPECS[hand].id)).toEqual([...HANDS]);
    expect(PAINTS.map((paint) => PAINT_SPECS[paint].id)).toEqual([...PAINTS]);
  });

  it("gives the monk the quill's pen", () => {
    // Bug: a tweak to one of the two, so the monk's ground is no longer the quill's.
    const { id, projection, roof, tree, ...pen } = HAND_SPECS.monk;
    expect(HAND_SPECS.quill).toMatchObject(pen);
    expect([id, projection, roof, tree]).toEqual(["monk", "elevation", "none", "standing"]);
  });

  it("never asks the written face for a weight or slant it lacks", () => {
    // Bug: a bold or italic Fondamento, which the browser fakes by smearing or shearing the letters.
    const written = [FONTS.quill, FONTS.monk]
      .flatMap((set) => Object.values(set).flatMap((v) => (v && "family" in v ? [v] : v ? Object.values(v) : [])))
      .filter((spec) => spec.family === "Fondamento");
    expect(written.length).toBeGreaterThan(20);
    expect(written.filter((spec) => spec.weight !== 400 || spec.style !== "normal")).toEqual([]);
  });
});
