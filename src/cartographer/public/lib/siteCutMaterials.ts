/*
 * Which tile set each part of a cut town square is painted with (#1456 story 17). The one table of it.
 */
import type { LibraryTilePack } from "@/cartographer/lib/userPack.types";
import type { BoundKind, PackRef } from "@/types/dungeonMap.types";

/**
 * Pack ids in order of preference, per role. A town street is never a dungeon's flagstones: it takes the `town` set's
 * cobble, and an unpaved lane the `earth` set's trodden dirt (one set has one floor, so it is a set of its own). Until
 * those are published both take `sandy-ruins`' tan stone, the nearest the older sets have. Yards are green like the
 * open ground, so that the streets stay readable beside them.
 *
 * `pier` is a pier's planks and `pierEdge` its side. `town` and `harbour` come first where they are wanted and every
 * such role ends on an older set, so a cut works before either is published (#1465).
 */
export const CUT_MATERIAL_PREFERENCE = {
  ground: ["forest"],
  street: ["town", "sandy-ruins"],
  lane: ["earth", "sandy-ruins", "forest"],
  yard: ["forest", "sandy-ruins"],
  water: ["water"],
  pier: ["harbour", "wood-interior"],
  timberFloor: ["wood-interior"],
  timberWall: ["wood-interior"],
  stoneFloor: ["stone-dungeon"],
  stoneWall: ["stone-dungeon"],
  fence: ["town", "wood-interior"],
  hedge: ["town", "forest"],
  cliff: ["town", "stone-dungeon"],
  pierEdge: ["town", "wood-interior"],
} as const satisfies Record<string, readonly string[]>;

export type CutMaterialRole = keyof typeof CUT_MATERIAL_PREFERENCE;
export type CutMaterials = Record<CutMaterialRole, PackRef>;

type PublishedPacks = readonly Pick<LibraryTilePack, "pack_id" | "pack_version" | "status">[];

/** One role's set: the first preferred id that is published, at its newest published version. */
function materialFor(role: CutMaterialRole, packs: PublishedPacks): PackRef | null {
  for (const packId of CUT_MATERIAL_PREFERENCE[role]) {
    const versions = packs.filter((pack) => pack.status === "published" && pack.pack_id === packId).map((pack) => pack.pack_version);
    if (versions.length > 0) return { pack_id: packId, pack_version: Math.max(...versions), variant: 0 };
  }
  return null;
}

/** The preference table against what is published now. A role with no published pack throws: nothing is left out. */
export function resolveCutMaterials(packs: PublishedPacks): CutMaterials {
  const entries = (Object.keys(CUT_MATERIAL_PREFERENCE) as CutMaterialRole[]).map((role) => {
    const material = materialFor(role, packs);
    if (!material) throw new Error(`No published tile set for ${role} (wanted ${CUT_MATERIAL_PREFERENCE[role].join(" or ")})`);
    return [role, material];
  });
  return Object.fromEntries(entries) as CutMaterials;
}

export const BOUND_ROLE: Record<BoundKind, CutMaterialRole> = { fence: "fence", hedge: "hedge", cliff: "cliff", pier: "pierEdge" };

/** The set a hand-laid bound is drawn in, from the same table as a cut one; null when none of them is published. */
export function boundMaterial(kind: BoundKind, packs: PublishedPacks): PackRef | null {
  return materialFor(BOUND_ROLE[kind], packs);
}
