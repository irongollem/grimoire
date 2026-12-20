/*
 * Which tile set each part of a cut town square is painted with (#1456 story 17). The one table of it.
 */
import type { LibraryTilePack } from "@/cartographer/lib/userPack.types";
import type { PackRef } from "@/types/dungeonMap.types";

/**
 * Pack ids in order of preference, per role. A town street is never a dungeon's flagstones: `sandy-ruins`' tan stone
 * is the nearest the published sets have to packed earth and cobble. They hold no second outdoor earth, so lanes
 * share it; yards are green like the open ground, so that the streets stay readable beside them.
 */
export const CUT_MATERIAL_PREFERENCE = {
  ground: ["forest"],
  street: ["sandy-ruins"],
  lane: ["sandy-ruins", "forest"],
  yard: ["forest", "sandy-ruins"],
  water: ["water"],
  timberFloor: ["wood-interior"],
  timberWall: ["wood-interior"],
  stoneFloor: ["stone-dungeon"],
  stoneWall: ["stone-dungeon"],
} as const satisfies Record<string, readonly string[]>;

export type CutMaterialRole = keyof typeof CUT_MATERIAL_PREFERENCE;
export type CutMaterials = Record<CutMaterialRole, PackRef>;

/** The preference table against what is published now. A role with no published pack throws: nothing is left out. */
export function resolveCutMaterials(packs: readonly Pick<LibraryTilePack, "pack_id" | "pack_version" | "status">[]): CutMaterials {
  const published = new Map<string, number>();
  for (const pack of packs) {
    if (pack.status !== "published") continue;
    published.set(pack.pack_id, Math.max(pack.pack_version, published.get(pack.pack_id) ?? 0));
  }
  const entries = Object.entries(CUT_MATERIAL_PREFERENCE).map(([role, preference]) => {
    const packId = preference.find((id) => published.has(id));
    if (!packId) throw new Error(`No published tile set for ${role} (wanted ${preference.join(" or ")})`);
    return [role, { pack_id: packId, pack_version: published.get(packId)!, variant: 0 }];
  });
  return Object.fromEntries(entries) as CutMaterials;
}
