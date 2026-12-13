import { describe, expect, it } from "vitest";
import { extendLayout, isLetterboxed, nearestAiSize, refineLayout, sendDimensions } from "./aiPicture";

describe("nearestAiSize", () => {
  // Bug: comparing ratios linearly sent a 2:1 banner to the square instead of the landscape oblong.
  it("picks the oblong whose shape is nearest, on a log scale", () => {
    expect(nearestAiSize(1000, 1000)).toBe("1024x1024");
    expect(nearestAiSize(2000, 1000)).toBe("1536x1024");
    expect(nearestAiSize(1000, 2000)).toBe("1024x1536");
    expect(nearestAiSize(1100, 1000)).toBe("1024x1024");
  });
});

describe("sendDimensions", () => {
  it("keeps the shape and caps the long edge, never scaling a small picture up", () => {
    expect(sendDimensions({ width: 3072, height: 2048 })).toEqual({ width: 1536, height: 1024 });
    expect(sendDimensions({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
  });
});

describe("extendLayout", () => {
  it("grows sideways into the landscape oblong, the picture at the far side from the edge", () => {
    const right = extendLayout({ width: 1000, height: 1000 }, "right");
    expect(right).toEqual({ size: "1536x1024", canvas: { width: 1536, height: 1024 }, picture: { x: 0, y: 0, width: 1024, height: 1024 } });
    // Bug: the picture sat on the edge it was meant to grow toward, leaving no margin on the page side.
    expect(extendLayout({ width: 1000, height: 1000 }, "left")?.picture.x).toBe(512);
  });

  it("grows up or down into the portrait oblong", () => {
    const bottom = extendLayout({ width: 1000, height: 1000 }, "bottom");
    expect(bottom?.picture).toEqual({ x: 0, y: 0, width: 1024, height: 1024 });
    expect(extendLayout({ width: 1000, height: 1000 }, "top")?.picture.y).toBe(512);
  });

  it("is null when the picture already fills the shape, so no credits are spent on an empty margin", () => {
    expect(extendLayout({ width: 3000, height: 1000 }, "right")).toBeNull();
    expect(extendLayout({ width: 1000, height: 3000 }, "bottom")).toBeNull();
  });
});

describe("refineLayout", () => {
  // Bug: a 4:3 picture was sent at its own shape and stored as the 3:2 oblong the model answered in, so a refine
  // squashed or reframed it. Fitted whole and centred, the result crops back to exactly 4:3.
  it("fits a picture whole into the nearest oblong, centred, keeping its shape", () => {
    const layout = refineLayout({ width: 1600, height: 1200 });
    expect(layout.size).toBe("1536x1024");
    expect(layout.canvas).toEqual({ width: 1536, height: 1024 });
    expect(layout.picture).toEqual({ x: 85, y: 0, width: 1365, height: 1024 });
    expect(isLetterboxed(layout)).toBe(true);
  });

  it("fills the canvas when the picture is already the oblong's shape, so nothing is cropped", () => {
    const layout = refineLayout({ width: 900, height: 600 });
    expect(layout.picture).toEqual({ x: 0, y: 0, width: 1536, height: 1024 });
    expect(isLetterboxed(layout)).toBe(false);
  });

  it("scales the whole canvas down for a smaller send, keeping the oblong's shape", () => {
    const layout = refineLayout({ width: 1000, height: 2000 }, 768);
    expect(layout.size).toBe("1024x1536");
    expect(layout.canvas).toEqual({ width: 512, height: 768 });
    expect(layout.picture).toEqual({ x: 64, y: 0, width: 384, height: 768 });
  });
});
