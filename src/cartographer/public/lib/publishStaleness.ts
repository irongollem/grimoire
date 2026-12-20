// ── Publish staleness: how far the Atlas's copy lags the drawing (#884, S5) ──
//
// Backs the Drawing layer's stale read (frame 03): reconstructs a
// `DerivedStructure` from the Atlas's OWN regions and doors so it can be
// diffed against the live Cartographer drawing with the same `structureDelta`
// the publish review uses. It lives in the slice because it is that
// comparison: the Atlas hands over its rows and gets a verdict back.

import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import type { DungeonMap } from "@/types/dungeonMap.types";
import type { DoorSegment } from "@/types/locationDoor.types";
import { cellSignature } from "@/lib/map/cellSignature";
import { doorSegment } from "@/lib/locations/doors";
import { planPublish } from "@/cartographer/lib/publish";
import type { LocationDoor } from "@/types/locationDoor.types";
import { deriveStructure, structureDelta } from "./structure";
import type { DerivedStructure, DerivedWay } from "./structure.types";

/**
 * Rebuilds a minimal `DerivedStructure` from what the Atlas itself already
 * holds — its traced `space` regions and its doors' `edge_key`s — so
 * it can stand as the "before" side of `structureDelta` against a fresh
 * `deriveStructure(map)`. Only the fields `structureDelta` actually reads
 * (`signature`/`cells` on a space, `edgeKey` on a way) need to be genuine;
 * `fromKey`/`toKey` are never compared by that function, so a placeholder is
 * honest rather than a guess.
 */
export function structureFromSite(
  regions: readonly LocationMapRegion[],
  doors: readonly { edge_key: string | null; segment: DoorSegment | null }[],
): DerivedStructure {
  const spaceRegions = regions.filter((r) => r.region_role === "space" && r.cells.length > 0);
  const spaces = spaceRegions.map((r) => ({
    key: `s:${r.id}`,
    cells: r.cells,
    signature: r.cell_signature ?? cellSignature(r.cells),
    // The delta compares cells and signatures only; a row without an outline has nothing to say here.
    outline: r.vertices === null ? [] : r.vertices,
    name: r.label,
    nameSource: null,
  }));
  const ways: DerivedWay[] = doors.flatMap((d): DerivedWay[] => {
    const segment = doorSegment(d);
    // A door with no line (never placed, or a uuid key with no segment) is not part of the drawn structure.
    if (d.edge_key === null || segment === null) return [];
    return [{ edgeKey: d.edge_key, segment, kind: "door", fromKey: "", toKey: "" }];
  });
  return { spaces, ways, stairs: [], links: [] };
}

export interface PublishStaleness {
  /** How many revs behind the live drawing the last publish is. */
  behind: number;
  delta: ReturnType<typeof structureDelta>;
}

/**
 * Null when there is nothing to compare (no source map, or the last publish
 * already carries the map's current rev) — the fresh state the Drawing layer
 * renders instead of the stale variant.
 */
export function publishStaleness(
  location: { map_published_rev: number | null },
  map: Pick<DungeonMap, "rev" | "layers" | "metadata"> | null | undefined,
  before: DerivedStructure,
): PublishStaleness | null {
  if (!map || location.map_published_rev === null) return null;
  const behind = map.rev - location.map_published_rev;
  if (behind <= 0) return null;
  const after = deriveStructure(map);
  const delta = structureDelta(before, after);
  if (!map.layers.roomsOnAsk) return { behind, delta };
  // Rooms on ask: a space without a room is a choice the DM made, not a room the Atlas is missing, and a door of
  // such a space is only drawing. What a publish would write is the plan's to say.
  return { behind, delta: { ...delta, newSpaces: 0, newWays: plannedDoors(before, after) } };
}

/** The doors a rooms-on-ask publish would create, planned against what `structureFromSite` read off the Atlas. */
function plannedDoors(before: DerivedStructure, after: DerivedStructure): number {
  const regions = before.spaces.map(
    (space) =>
      ({ region_role: "space", space_location_id: space.key, cells: space.cells, cell_signature: space.signature }) as LocationMapRegion,
  );
  // Only the key decides whether a door is new.
  const doors = before.ways.map((way) => ({ edge_key: way.edgeKey }) as LocationDoor);
  const input = { siteId: "", derived: after, spaces: [], regions, doors, placements: [], roomsOnAsk: true };
  return planPublish(input).summary.newDoors;
}
