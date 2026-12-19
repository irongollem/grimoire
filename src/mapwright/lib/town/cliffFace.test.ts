import { describe, expect, it } from "vitest";
import { CLIFF_FACE } from "@/mapwright/lib/strokes";
import { cliffFaceOf } from "@/mapwright/lib/town/cliffFace";

// A crest running east along y = 0: the high ground is on its left, which on a y-south sheet is north (y < 0).
const crest = [{ strokeId: "c", points: [[-100, 0], [0, 0], [100, 0]] as [number, number][] }];

describe("cliffFaceOf", () => {
  const face = cliffFaceOf(crest);

  it("is the low side of the crest to its foot, and a margin of the high side at the lip", () => {
    // Bug: the face read on the high side, which is the ground a road may walk to the stair.
    expect(face(0, CLIFF_FACE / 2)).toBe(true);
    expect(face(0, 2)).toBe(true);
    expect(face(0, -2)).toBe(true);
    expect(face(0, -CLIFF_FACE)).toBe(false);
    expect(face(0, CLIFF_FACE + 10)).toBe(false);
  });

  it("is nowhere when there is no cliff", () => {
    expect(cliffFaceOf([])(0, 5)).toBe(false);
  });
});
