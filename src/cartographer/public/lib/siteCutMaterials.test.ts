import { describe, expect, it } from "vitest";
import { resolveCutMaterials } from "./siteCutMaterials";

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
