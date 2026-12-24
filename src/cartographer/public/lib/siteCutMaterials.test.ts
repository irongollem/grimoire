import { describe, expect, it } from "vitest";
import { boundMaterial, resolveCutMaterials } from "./siteCutMaterials";

const PACKS = ["forest", "sandy-ruins", "water", "wood-interior", "stone-dungeon"].map((pack_id) => ({
  pack_id,
  pack_version: 3,
  status: "published" as const,
}));
const without = (id: string) => PACKS.filter((pack) => pack.pack_id !== id);

describe("resolveCutMaterials", () => {
  it("never paints a town street with the dungeon floor, or in the open ground's colour", () => {
    const { street, lane, ground } = resolveCutMaterials(PACKS);
    expect([street.pack_id, lane.pack_id]).not.toContain("stone-dungeon");
    expect(street.pack_id).not.toBe(ground.pack_id);
  });

  it("uses the version the library row holds now", () => {
    const packs = PACKS.map((pack) => ({ ...pack, pack_version: 7 }));
    expect(resolveCutMaterials(packs).timberWall).toEqual({ pack_id: "wood-interior", pack_version: 7, variant: 0 });
  });

  it("throws rather than leave a role out when its pack is missing", () => {
    expect(() => resolveCutMaterials(without("water"))).toThrow(/water/);
  });

  it("does not use a draft pack, even as the only one for a role", () => {
    const packs = PACKS.map((pack) => (pack.pack_id === "water" ? { ...pack, status: "draft" as const } : pack));
    expect(() => resolveCutMaterials(packs)).toThrow(/water/);
  });
});

describe("outdoor materials (#1465)", () => {
  // The twelve sets published today; `town` and `harbour` are painted after this code ships.
  const TODAY = [
    "stone-dungeon", "icy-cave", "wood-interior", "sandy-ruins", "forest", "black-rock",
    "celestial-observatory", "lava-cavern", "marble-palace", "sewer-swamp", "underdark", "water",
  ].map((pack_id) => ({ pack_id, pack_version: 2, status: "published" as const }));
  const withSet = (pack_id: string) => [...TODAY, { pack_id, pack_version: 1, status: "published" as const }];

  it("paves a lane with packed earth once that set is published (bug: orange sandstone slabs beside the cobbles)", () => {
    const published = [...PACKS, { pack_id: "earth", pack_version: 1, status: "published" as const }];
    expect(resolveCutMaterials(published).lane.pack_id).toBe("earth");
    expect(resolveCutMaterials(PACKS).lane.pack_id).toBe("sandy-ruins");
  });

  it("cuts with today's sets: every role answered, sandstone streets, oak piers, a forest hedge", () => {
    const materials = resolveCutMaterials(TODAY);
    expect(materials.street.pack_id).toBe("sandy-ruins");
    expect(materials.pier.pack_id).toBe("wood-interior");
    expect(materials.hedge.pack_id).toBe("forest");
    expect(materials.fence.pack_id).toBe("wood-interior");
    expect(materials.cliff.pack_id).toBe("stone-dungeon");
    expect(materials.pierEdge.pack_id).toBe("wood-interior");
  });

  it("takes the town and harbour sets once they are published", () => {
    const town = resolveCutMaterials(withSet("town"));
    expect([town.street, town.fence, town.hedge, town.cliff, town.pierEdge].map((ref) => ref.pack_id)).toEqual(Array(5).fill("town"));
    expect(resolveCutMaterials(withSet("harbour")).pier.pack_id).toBe("harbour");
  });

  it.each([["fence", "wood-interior"], ["hedge", "forest"], ["cliff", "stone-dungeon"], ["pier", "wood-interior"]] as const)(
    "draws a hand-laid %s from the same table as a cut one",
    (kind, packId) => {
      expect(boundMaterial(kind, TODAY)).toEqual({ pack_id: packId, pack_version: 2, variant: 0 });
    },
  );

  it("answers null for a bound no published set can draw, a draft included, without throwing", () => {
    expect(boundMaterial("hedge", [])).toBeNull();
    expect(boundMaterial("hedge", [{ pack_id: "town", pack_version: 1, status: "draft" }])).toBeNull();
  });
});
