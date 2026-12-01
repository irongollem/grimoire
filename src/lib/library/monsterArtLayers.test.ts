import { describe, expect, it } from "vitest";
import { overridesByEntry, withLibraryArt, withLibraryArtAll } from "./monsterArtLayers";

describe("overridesByEntry", () => {
  it("keys each override row by the library id it sits over, keeping its fields as stored", () => {
    // Fails if the map is keyed by anything but entry_id, or if a null field is dropped (null means "no override" downstream).
    const result = overridesByEntry([
      { entry_id: "goblin", image_url: null, cutout_url: "mine-cut.webp", portrait_focal_point: null },
      { entry_id: "owlbear", image_url: "mine.webp", cutout_url: null, portrait_focal_point: { x: 0.2, y: 0.8 } },
    ]);
    expect(result).toEqual({
      goblin: { image_url: null, cutout_url: "mine-cut.webp", portrait_focal_point: null },
      owlbear: { image_url: "mine.webp", cutout_url: null, portrait_focal_point: { x: 0.2, y: 0.8 } },
    });
  });
});

describe("withLibraryArt", () => {
  const row = {
    image_url: "row-picture.webp",
    cutout_url: "row-cutout.webp",
    portrait_focal_point: { x: 0.1, y: 0.1 },
  } as unknown as Parameters<typeof withLibraryArt>[0];

  it("returns the row unchanged when there is no art entry", () => {
    expect(withLibraryArt(row, undefined)).toBe(row);
  });

  it("overrides every field the art entry sets", () => {
    const result = withLibraryArt(row, {
      image_url: "art-picture.webp",
      cutout_url: "art-cutout.webp",
      portrait_focal_point: { x: 0.9, y: 0.9 },
    });
    expect(result.image_url).toBe("art-picture.webp");
    expect(result.cutout_url).toBe("art-cutout.webp");
    expect(result.portrait_focal_point).toEqual({ x: 0.9, y: 0.9 });
  });

  it("falls back to the row's own value for a field the override leaves null (per field, the cutout from the row when not overridden)", () => {
    const result = withLibraryArt(row, { image_url: null, cutout_url: "art-cutout.webp", portrait_focal_point: null });
    expect(result.image_url).toBe("row-picture.webp");
    expect(result.cutout_url).toBe("art-cutout.webp");
    expect(result.portrait_focal_point).toEqual({ x: 0.1, y: 0.1 });
  });
});

describe("withLibraryArt: the cutout now lives on the row", () => {
  it("shows the row's cutout when the override only sets the picture", () => {
    // Fails if the override's null cutout blanks the row's own cutout (the Table token would lose its picture).
    const row = { image_url: "r.webp", cutout_url: "r-cut.webp", portrait_focal_point: null } as unknown as Parameters<typeof withLibraryArt>[0];
    const result = withLibraryArt(row, { image_url: "mine.webp", cutout_url: null, portrait_focal_point: null });
    expect(result.image_url).toBe("mine.webp");
    expect(result.cutout_url).toBe("r-cut.webp");
  });
});

describe("withLibraryArtAll", () => {
  const rows = [
    { id: "srd_srd_adult_brass_dragon", image_url: "brass.webp", cutout_url: null, portrait_focal_point: null },
    { id: "srd_srd_goblin", image_url: "goblin.webp", cutout_url: null, portrait_focal_point: { x: 50, y: 30 } },
  ] as unknown as Parameters<typeof withLibraryArtAll>[0];

  it("gives a list row the focal point a DM set on its library art, keeping the row's picture", () => {
    const result = withLibraryArtAll(rows, {
      srd_srd_adult_brass_dragon: { image_url: null, cutout_url: null, portrait_focal_point: { x: 23, y: 17 } },
    });
    expect(result[0].image_url).toBe("brass.webp");
    expect(result[0].portrait_focal_point).toEqual({ x: 23, y: 17 });
    expect(result[1]).toBe(rows[1]);
  });

  it("returns the rows unchanged while the art map has not loaded", () => {
    expect(withLibraryArtAll(rows, undefined)).toEqual(rows);
  });
});
