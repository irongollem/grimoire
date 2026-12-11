// ── Site readiness: the DM's pre-session gap check (#868, frame 02) ──────────
//
// "Floor plan" callout beside the scale rail: five short pills that say what
// a site is missing before a session, not during one — the site analogue of
// the Quest Board's gap chips. Everything here is pure derivation over data
// `useSiteStructure` already gathers; nothing here writes anything.
//
// This module also holds `structureFromSite` and `publishStaleness`, which
// back the Drawing's publish-staleness read (#884, S5): reconstructing a
// `DerivedStructure` from the Atlas's OWN regions/doors so it can be diffed
// against the live Cartographer drawing with the same `structureDelta` the
// publish review uses.

import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import type { LocationType } from "@/types/location.types";
import { spaceNoun } from "@/lib/locations/tiers";
import { pluralizeCount } from "@/lib/utils";
import type { DungeonMap } from "@/types/dungeonMap.types";
import { deriveStructure, structureDelta } from "@/cartographer/public/lib/structure";
import type { DerivedStructure, DerivedWay } from "@/cartographer/public/lib/structure.types";
import { cellSignature } from "@/cartographer/public/lib/cellSignature";
import { doorSegment } from "@/lib/locations/doors";
import type { DoorSegment } from "@/types/locationDoor.types";
import { frameCalibration, hasAnyMapLayer, type MapStackSource } from "@/lib/locations/mapStack";

// ── Readiness ─────────────────────────────────────────────────────────────

export interface ReadinessSpace {
  id: string;
}

export interface ReadinessDoor {
  from_location_id: string;
  /** Null means this way leads to untraced space (#884) — a gap `siteReadiness`
   *  now counts, since it resolves itself only when the DM traces the far
   *  side, exactly like an untraced room does. */
  to_location_id: string | null;
  edge_key: string | null;
}

export interface SiteReadinessInput {
  location: MapStackSource;
  /**
   * The site's own type, for the noun its parts are counted with (#887) — a
   * `wilds` divides into `grounds`, everything else into `room`s.
   *
   * It sits here rather than on `location` deliberately: `MapStackSource` is
   * `Pick<Location, "map_url" | "grid_calibration" | ...>`, a type about map
   * *layers*, and `location_type` is not a map-stack fact. Widening it to
   * carry one would push the field onto every map-stack reader to satisfy a
   * caption in this module.
   *
   * Optional, so a caller that genuinely does not know defaults to
   * "room"/"rooms" through `spaceNoun` — the wording every caller expected
   * before this existed.
   */
  siteType?: LocationType | null;
  /** This site's bindable children — rooms and nested sites alike. */
  spaces: readonly ReadinessSpace[];
  regions: readonly LocationMapRegion[];
  doors: readonly ReadinessDoor[];
}

export interface SiteReadiness {
  mapped: boolean;
  calibrated: boolean;
  traced: boolean;
  bound: boolean;
  waysOut: boolean;
  /** Traced `space`-role regions with no `space_location_id` — drawn, not named. */
  unboundSpaces: number;
  /** Bindable children with no region bound to them at all — named nowhere on the map. */
  untracedSpaces: number;
  /** Placed doors (an `edge_key`) whose far side is still untraced (#884) —
   *  a way out to nowhere yet. */
  oneSidedWays: number;
  /** The single most pressing gap, or null when `bound` holds cleanly. */
  caption: string | null;
}

/**
 * Five checks in a fixed order: mapped, calibrated, traced, bound, ways out.
 * `bound` reads two different gaps under one flag — a region traced but never
 * bound to a room, and a room with no region at all — because a DM fixing
 * either one is doing the same job: making the floor plan agree with the room
 * list. `caption` reports whichever is more actionable first: an unbound
 * shape is a one-click fix (pick a room), while an untraced room needs new
 * ink drawn, so the cheaper fix leads.
 */
export function siteReadiness(input: SiteReadinessInput): SiteReadiness {
  const { location, siteType, spaces, regions, doors } = input;
  const tracedRegions = regions.filter((r) => r.region_role === "space" && r.cells.length > 0);

  const unboundSpaces = tracedRegions.filter((r) => r.space_location_id === null).length;
  const boundSpaceIds = new Set(
    tracedRegions
      .map((r) => r.space_location_id)
      .filter((id): id is string => id !== null),
  );
  const untracedSpaces = spaces.filter((s) => !boundSpaceIds.has(s.id)).length;

  const mapped = hasAnyMapLayer(location);
  const calibrated = !!frameCalibration(location);
  const traced = tracedRegions.length > 0;
  const bound = unboundSpaces === 0 && untracedSpaces === 0;
  const waysOut = doors.length > 0;
  const oneSidedWays = doors.filter((d) => d.edge_key !== null && d.to_location_id === null).length;

  let caption: string | null = null;
  if (unboundSpaces > 0) {
    caption = `${unboundSpaces} space${unboundSpaces === 1 ? "" : "s"} unbound`;
  } else if (untracedSpaces > 0) {
    // The noun follows the site's own type (#887) — a wood's untraced parts
    // are grounds, not rooms. `spaceNoun` is the single reader; see its
    // docstring in tiers.ts for why the three site-parts facts live together.
    const noun = spaceNoun(siteType);
    caption = `${pluralizeCount(untracedSpaces, noun.singular, noun.plural)} untraced`;
  } else if (oneSidedWays > 0) {
    caption = `${oneSidedWays} way${oneSidedWays === 1 ? "" : "s"} out lead${oneSidedWays === 1 ? "s" : ""} nowhere yet`;
  }

  return { mapped, calibrated, traced, bound, waysOut, unboundSpaces, untracedSpaces, oneSidedWays, caption };
}

// ── Publish staleness (frame 03) ─────────────────────────────────────────────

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
  return { behind, delta: structureDelta(before, deriveStructure(map)) };
}
