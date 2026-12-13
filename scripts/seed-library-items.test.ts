import { describe, expect, it } from "vitest";
import { loadBundledDatasets, resolveItemArt, withoutStoredPictures } from "./seed-library-items";

// 2024 Basic Rules, Equipment, Arcane Focus. The bundled importer used to clear every focus flag.
it("keeps the Far Traveller and Arcane Apprentice focuses usable for casting after import", async () => {
  const rows = await loadBundledDatasets();
  for (const name of ["Crystal", "Arcane Focus (Wand)"]) {
    expect(rows.find((row) => row.name === name)).toMatchObject({ is_arcane_focus: true, ruleset: null });
  }
  expect(rows.find((row) => row.name === "Merchant's Scale")).toMatchObject({ is_arcane_focus: false });
});

it("keeps every pack child linked to a seeded item that can be granted without another expansion", async () => {
  const catalogue = new Map((await loadBundledDatasets()).map((item) => [item.id, item]));
  for (const pack of catalogue.values()) {
    for (const child of pack.bundle_items ?? []) {
      const row = catalogue.get(child.library_item_id);
      expect(row, pack.name).toBeDefined();
      expect(row?.bundle_items?.length ?? 0, pack.name).toBe(0);
    }
  }
});

const item = (id: string, name: string, image_url: string | null = null, image_focal_point: { x: number; y: number } | null = null) => ({
  id,
  name,
  image_url,
  image_focal_point,
});

describe("withoutStoredPictures", () => {
  // Bug: the importer's `image_url: null` (open5eImport baseItem) reaching the upsert, which blanked every stored picture on a re-import.
  it("sends neither the picture nor its focal point", () => {
    const rows = withoutStoredPictures([{ id: "a", name: "Dagger", image_url: null, image_focal_point: null }]);
    expect(rows).toEqual([{ id: "a", name: "Dagger" }]);
    expect(Object.keys(rows[0])).not.toContain("image_url");
    expect(Object.keys(rows[0])).not.toContain("image_focal_point");
  });
});

describe("resolveItemArt", () => {
  // Bug: a row that has its own picture being given a namesake's, in either import mode.
  it("never replaces a picture a row has", () => {
    expect(resolveItemArt([item("a", "Dagger", "a.webp"), item("b", "Dagger", "b.webp")])).toEqual([]);
  });

  // Bug: only the first same-named row filled (the 2014 and 2024 copies, and the case-insensitive namesake, all need it).
  it("fills every same-named row that has none, case-insensitively, with the focal point", () => {
    const resolved = resolveItemArt([item("a", "Scale Mail", "s.webp", { x: 1, y: 2 }), item("b", "Scale mail"), item("c", "SCALE MAIL")]);
    expect(resolved).toEqual([
      { id: "b", image_url: "s.webp", image_focal_point: { x: 1, y: 2 } },
      { id: "c", image_url: "s.webp", image_focal_point: { x: 1, y: 2 } },
    ]);
  });

  // Bug: row order deciding the donor, so two runs could disagree.
  it("takes the picture of the lowest id when several same-named rows have one", () => {
    const resolved = resolveItemArt([item("z", "Orb", "z.webp"), item("a", "Orb", "a.webp"), item("m", "Orb")]);
    expect(resolved).toEqual([{ id: "m", image_url: "a.webp", image_focal_point: null }]);
  });

  it("leaves a row with no pictured namesake alone", () => {
    expect(resolveItemArt([item("a", "Orb", "o.webp"), item("b", "Lone")])).toEqual([]);
  });
});
