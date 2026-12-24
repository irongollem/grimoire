// ── Publish to Atlas: reconcile a derived structure (#868, epic #868) ──────
//
// "It is a diff, not an import" (frame 05, "Publish review"): every row in
// the returned plan says what it will do, matched against what the Atlas
// already holds by cell signature or edge key, never by blindly overwriting.
// The map is not the authority — the drawing proposes, the Atlas decides
// (frame 01) — so a region, door or placement a DM has touched by hand
// (`derived_from === "dm"`, or door fields a re-publish would clobber) is
// held back and offered rather than applied.
//
// This module only *plans*. It reads the current Atlas state and the fresh
// `DerivedStructure` and returns a `PublishPlan` the review modal renders
// and a later write step applies — no Supabase writes happen here, which is
// what keeps it pure and cheap to test.
//
// Two things are never deleted, per frame 01 and the "Nothing is deleted"
// caption: a bound region whose cells no longer match anything derived
// becomes `orphan` (never a delete — removing it stays a deliberate act in
// the Rooms panel), and a placement whose cell now falls outside every
// derived space becomes `lost-room` (stays room-level, cell key kept).

import { compareWaysByPosition } from "@/cartographer/public/lib/structure";
import { indexSpacesByCell, resolveSegmentEndpoints } from "@/lib/locations/doors";
import { placementTargetId } from "@/lib/dungeon-features/library";
import type { CellKey, CellMetadata } from "@/types/dungeonMap.types";
import type { LocationType } from "@/types/location.types";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import type { DoorKind, LocationDoor } from "@/types/locationDoor.types";
import type { LocationPlacement, LocationPlacementKind } from "@/types/locationPlacement.types";
import { placementKind } from "@/types/locationPlacement.types";
import type {
  DerivedLink,
  DerivedSpace,
  DerivedStair,
  DerivedStructure,
  DerivedWay,
} from "@/cartographer/public/lib/structure.types";

/** The two kinds a map cell can create a placement for. */
type PlacementTargetKind = Extract<LocationPlacementKind, "trap" | "dungeon_feature">;

export interface PublishInputs {
  siteId: string;
  derived: DerivedStructure;
  /** Direct children of the site that are bindable spaces (rooms and nested sites). */
  spaces: ReadonlyArray<{ id: string; name: string; location_type: LocationType }>;
  regions: readonly LocationMapRegion[]; // every region of the site
  doors: readonly LocationDoor[]; // every door whose endpoints are children of the site
  placements: readonly LocationPlacement[]; // every placement on any of the site's spaces
  /** Stairs the DM has already resolved in the review: cellKey → target space id (may be a nested site). */
  stairTargets?: Readonly<Record<CellKey, string>>;
  /** `layers.roomsOnAsk` (a map cut from a town): only the rooms the DM picked exist. A derived space with no match
   *  is plain drawing, not a room to create; its ways lead nowhere and its placements sit on the site. */
  roomsOnAsk?: boolean;
}


export type SpaceChange =
  | { kind: "create"; space: DerivedSpace; proposedName: string } // new room + bound region
  | { kind: "bind"; space: DerivedSpace; spaceId: string } // an existing room with no region yet, same name → fresh region bound to it
  | { kind: "update"; space: DerivedSpace; region: LocationMapRegion; before: number; after: number; reason: "shape" }
  | { kind: "held"; space: DerivedSpace; region: LocationMapRegion; reason: "dm-edited" } // derived_from === "dm" and cells differ → offered, not applied
  | { kind: "skip"; space: DerivedSpace; region: LocationMapRegion } // same signature
  | { kind: "orphan"; region: LocationMapRegion }; // bound region whose signature/overlap has no derived space any more

export type WayChange =
  | { kind: "create"; way: DerivedWay; fromSpaceId: string; toSpaceId: string | null; leadsOut?: boolean } // ids resolved through SpaceChange results (a "create" space gets its id at apply time — see spaceIdFor helper below); a null far end is a door that leads nowhere yet (one room beside a floorless way)
  | { kind: "no-room"; way: DerivedWay } // a floorless way with no bound room beside it: writes nothing, the review says so
  | { kind: "held"; way: DerivedWay; door: LocationDoor; reason: "dm-edited" } // matched by edgeKey but the door has starts_locked/is_secret/lock_note/label set by the DM → keep mine
  | { kind: "update"; way: DerivedWay; door: LocationDoor; before: DoorKind; after: DoorKind } // matched by edgeKey, door carries NO DM authoring, but the drawing's door_kind changed (a closed door redrawn as an arch) → apply the new kind
  | { kind: "skip"; way: DerivedWay; door: LocationDoor }
  | { kind: "unresolved-stair"; stair: DerivedStair } // no target chosen yet
  | { kind: "create-stair"; stair: DerivedStair; fromSpaceId: string; toSpaceId: string };

export type SpaceRef = { kind: "existing"; spaceId: string } | { kind: "created"; spaceKey: string };

export type PlacementChange =
  | { kind: "create"; link: DerivedLink; target: { kind: PlacementTargetKind; id: string }; spaceRef: SpaceRef } // trap_id/feature_id links with no placement anywhere in the site carrying that entity+cell
  | { kind: "reanchor"; placement: LocationPlacement; spaceRef: SpaceRef } // placement.source_cell_key now lies in a different space
  | { kind: "keep"; placement: LocationPlacement } // still in its room
  | { kind: "lost-room"; placement: LocationPlacement } // its cell is in no space now; stays room-level, cell kept
  | { kind: "note"; link: DerivedLink; spaceRef: SpaceRef | null }; // encounter_id / note_id links: reported for the modal, not written (encounters and notes have their own location columns)

export interface PublishPlan {
  spaces: SpaceChange[];
  ways: WayChange[];
  placements: PlacementChange[];
  summary: {
    newRooms: number;
    boundRooms: number;
    regionUpdates: number;
    newDoors: number;
    doorUpdates: number;
    heldSpaces: number;
    heldWays: number;
    /** Floorless ways with no bound room beside them: written nowhere, listed in the review. */
    noRoomWays: number;
    orphans: number;
    reanchored: number;
  };
}

// ── Cell-key ordering ────────────────────────────────────────────────────
//
// Every array in the plan is ordered deterministically off the map's own
// coordinate space, the same numeric (y, then x) order `canonicalCells`
// uses — never insertion order, and never a lexical string sort, which would
// put "10,2" before "3,4". `key.split(":")[0]` peels the direction suffix
// off an edge key ("7,9:N") so one comparator serves cell keys and edge keys.

function cellXY(key: string): [number, number] {
  const [xs, ys] = key.split(":")[0]!.split(",");
  return [Number(xs), Number(ys)];
}

function compareByCell(a: string, b: string): number {
  const [ax, ay] = cellXY(a);
  const [bx, by] = cellXY(b);
  return ay - by || ax - bx || a.localeCompare(b);
}

// ── Space matching ──────────────────────────────────────────────────────

/**
 * Jaccard similarity of two cell sets. Both empty counts as identical (1) —
 * an empty set overlapping an empty set is not evidence of *no* relation,
 * it is simply not evidence either way, and treating it as a mismatch would
 * make an edge case behave like the strongest possible disagreement.
 */
export function jaccard(a: readonly CellKey[], b: readonly CellKey[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) return 1;
  let intersection = 0;
  for (const key of setA) if (setB.has(key)) intersection++;
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

/**
 * What two room names have to share to be the same room: case, spacing and a
 * leading article are how an Atlas name and a map label drift apart without
 * meaning anything ("The Library" in the Atlas, "Library" on the plan).
 */
export function roomNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ").replace(/^the /, "");
}

/**
 * Match one derived space to an existing bound region: identical signature
 * first (a re-publish of the same cells); else best Jaccard overlap ≥ 0.5
 * among the candidates (the room moved or resized); else, as a last resort,
 * an exact name match between the annotation and the bound space's name
 * (the shape changed enough to lose overlap, but the DM's label survived).
 * Exported so the test can pin the ladder directly.
 *
 * Filters `candidates` to bound space regions itself, so a caller can pass
 * a site's full region list without pre-filtering.
 */
export function matchSpace(
  space: DerivedSpace,
  candidates: readonly LocationMapRegion[],
  spaceNames: ReadonlyMap<string, string>,
): { region: LocationMapRegion; by: "signature" | "overlap" | "name" } | null {
  const pool = candidates.filter((r) => r.region_role === "space" && r.space_location_id !== null);

  const bySignature = pool.find((r) => r.cell_signature === space.signature);
  if (bySignature) return { region: bySignature, by: "signature" };

  let best: LocationMapRegion | null = null;
  let bestScore = 0;
  for (const region of pool) {
    const score = jaccard(space.cells, region.cells);
    if (score >= 0.5 && score > bestScore) {
      best = region;
      bestScore = score;
    }
  }
  if (best) return { region: best, by: "overlap" };

  if (space.name) {
    const key = roomNameKey(space.name);
    const byName = pool.find((r) => {
      const bound = r.space_location_id === null ? undefined : spaceNames.get(r.space_location_id);
      return bound !== undefined && roomNameKey(bound) === key;
    });
    if (byName) return { region: byName, by: "name" };
  }

  return null;
}

/** `created:<spaceKey>` is a placeholder id for a room this plan proposes to
 *  create — the apply step fills in the real id once it exists. Ways and
 *  placements resolve their endpoints through this rather than an id, so
 *  the plan can be fully computed before anything is written. */
const CREATED_PREFIX = "created:";

export function isCreatedRef(id: string): boolean {
  return id.startsWith(CREATED_PREFIX);
}

export function createdRefKey(id: string): string {
  return id.slice(CREATED_PREFIX.length);
}

function createdRef(spaceKey: string): string {
  return `${CREATED_PREFIX}${spaceKey}`;
}

function refToSpaceRef(id: string): SpaceRef {
  return isCreatedRef(id) ? { kind: "created", spaceKey: createdRefKey(id) } : { kind: "existing", spaceId: id };
}

// ── Spaces ───────────────────────────────────────────────────────────────

function planSpaces(input: PublishInputs): { changes: SpaceChange[]; spaceIdFor: Map<string, string> } {
  const spaceNames = new Map(input.spaces.map((s) => [s.id, s.name]));
  const candidates = input.regions.filter((r) => r.region_role === "space" && r.space_location_id !== null);
  const unmatched = [...candidates];
  // Rooms the DM wrote in the Atlas before the site had a drawing: no region
  // points at them yet, so the region ladder above can never reach them. A
  // first publish used to propose a second "Library" beside "The Library",
  // stranding the written room with its description and links. A derived
  // space whose label names one of these binds to it instead.
  const boundIds = new Set(candidates.map((r) => r.space_location_id));
  const unboundRooms = input.spaces.filter((s) => !boundIds.has(s.id));

  const sortedSpaces = [...input.derived.spaces].sort((a, b) => compareByCell(a.cells[0] ?? "0,0", b.cells[0] ?? "0,0"));

  const changes: SpaceChange[] = [];
  const spaceIdFor = new Map<string, string>();
  let createIndex = 0;

  for (const space of sortedSpaces) {
    const match = matchSpace(space, unmatched, spaceNames);
    if (!match) {
      const nameKey = space.name ? roomNameKey(space.name) : null;
      const roomIdx = nameKey === null ? -1 : unboundRooms.findIndex((room) => roomNameKey(room.name) === nameKey);
      if (roomIdx !== -1) {
        const [room] = unboundRooms.splice(roomIdx, 1);
        changes.push({ kind: "bind", space, spaceId: room!.id });
        spaceIdFor.set(space.key, room!.id);
        continue;
      }
      // No `spaceIdFor` entry: that absence is how ways, stairs and placements know this space has no room.
      if (input.roomsOnAsk) continue;
      createIndex++;
      changes.push({ kind: "create", space, proposedName: space.name ?? `Region ${createIndex}` });
      spaceIdFor.set(space.key, createdRef(space.key));
      continue;
    }

    const idx = unmatched.indexOf(match.region);
    if (idx !== -1) unmatched.splice(idx, 1);
    spaceIdFor.set(space.key, match.region.space_location_id!);

    if (match.by === "signature") {
      changes.push({ kind: "skip", space, region: match.region });
      continue;
    }

    if (match.region.derived_from === "dm") {
      changes.push({ kind: "held", space, region: match.region, reason: "dm-edited" });
    } else {
      changes.push({
        kind: "update",
        space,
        region: match.region,
        before: match.region.cells.length,
        after: space.cells.length,
        reason: "shape",
      });
    }
  }

  // Only a room the drawing once made can be lost by the drawing. A room the DM made by hand (the Zone tool, or
  // Assign inside a ring of walls on a map with no painted floor, #1197) carries no `cell_signature`: it never
  // mirrored a derived space, so a publish that derives none where it stands must leave it alone. Emptying it here
  // took every assigned room off a picture map the first time its walls were published.
  const orphans = unmatched
    .filter((region) => region.cell_signature !== null)
    .sort((a, b) => compareByCell(a.cells[0] ?? "0,0", b.cells[0] ?? "0,0"));
  for (const region of orphans) changes.push({ kind: "orphan", region });

  return { changes, spaceIdFor };
}

// ── Ways (doors, arches, stairs) ─────────────────────────────────────────

/** A new door. On a map cut from a town a room with nothing beyond its door opens onto the street (#1468); on any
 *  other drawing the far side is just not traced yet. */
function createdWay(way: DerivedWay, fromSpaceId: string, toSpaceId: string | null, roomsOnAsk?: boolean): WayChange {
  const leadsOut = roomsOnAsk === true && toSpaceId === null;
  return { kind: "create", way, fromSpaceId, toSpaceId, ...(leadsOut ? { leadsOut } : {}) };
}

function planWays(input: PublishInputs, spaceIdFor: Map<string, string>): WayChange[] {
  const doorsByEdge = new Map<string, LocationDoor>();
  for (const door of input.doors) {
    if (door.edge_key !== null) doorsByEdge.set(door.edge_key, door);
  }

  // Null is a space nobody asked a room for (`roomsOnAsk`); otherwise every derived space has, or gets, one.
  const spaceRefId = (spaceKey: string): string | null =>
    spaceIdFor.get(spaceKey) ?? (input.roomsOnAsk ? null : createdRef(spaceKey));

  const changes: WayChange[] = [];

  const cellToSite = indexSpacesByCell(input.regions);
  const sortedWays = [...input.derived.ways].sort(compareWaysByPosition);
  for (const way of sortedWays) {
    const door = doorsByEdge.get(way.edgeKey);
    if (!door) {
      if (way.fromKey === null || way.toKey === null) {
        // No painted floor either side: the rooms the DM assigned in Zoning decide.
        const ends = resolveSegmentEndpoints(way.segment, cellToSite);
        // On a rooms-on-ask map a door of an unpicked building is just drawing, not a gap for the review to list.
        if (ends !== null) changes.push(createdWay(way, ends.fromLocationId, ends.toLocationId, input.roomsOnAsk));
        else if (!input.roomsOnAsk) changes.push({ kind: "no-room", way });
        continue;
      }
      const from = spaceRefId(way.fromKey);
      const to = spaceRefId(way.toKey);
      // One roomed end is a door from that room, whichever side of the line it was drawn on.
      const fromSpaceId = from ?? to;
      if (fromSpaceId !== null) changes.push(createdWay(way, fromSpaceId, from === null ? null : to, input.roomsOnAsk));
      continue;
    }
    // Two signals, both held: `derived_from === "dm"` (#884) is the direct
    // one — the door tool stamps it the moment a DM places or moves a door
    // on the Atlas plan, the same column and the same rule `location_map_regions`
    // already uses. The older field-level proxy stays alongside it rather
    // than being replaced: editing a flag (secret, locked, label, lock note)
    // through `SiteWaysOutPanel.vue` doesn't itself touch
    // `derived_from`, so a 'publish'-provenance door the DM has since
    // customised still needs catching by what it carries, not just by who
    // positioned it.
    const dmAuthored =
      door.derived_from === "dm" ||
      door.starts_locked ||
      door.is_secret ||
      door.lock_note !== null ||
      door.label !== "";
    if (dmAuthored) {
      changes.push({ kind: "held", way, door, reason: "dm-edited" });
    } else if (door.door_kind !== way.kind) {
      changes.push({ kind: "update", way, door, before: door.door_kind, after: way.kind });
    } else {
      changes.push({ kind: "skip", way, door });
    }
  }

  const sortedStairs = [...input.derived.stairs].sort((a, b) => compareByCell(a.cellKey, b.cellKey));
  for (const stair of sortedStairs) {
    const fromSpaceId = stair.spaceKey === null ? null : spaceRefId(stair.spaceKey);
    // Rooms on ask: a stair with no room to start from is drawing. A target picked for it could write nothing.
    if (input.roomsOnAsk && fromSpaceId === null) continue;
    // A stair on a cell no space claims is never guessed at — always unresolved.
    if (fromSpaceId === null) {
      changes.push({ kind: "unresolved-stair", stair });
      continue;
    }
    const target = input.stairTargets?.[stair.cellKey];
    if (!target) {
      changes.push({ kind: "unresolved-stair", stair });
      continue;
    }
    changes.push({ kind: "create-stair", stair, fromSpaceId, toSpaceId: target });
  }

  return changes;
}

// ── Placements (traps, features — and the notes that ride along) ────────

function entityIdOf(placement: LocationPlacement): string | null {
  return placementTargetId(placement);
}

function placementChangeCellKey(change: PlacementChange): CellKey | null {
  switch (change.kind) {
    case "create":
    case "note":
      return change.link.cellKey;
    case "reanchor":
    case "keep":
    case "lost-room":
      return change.placement.source_cell_key;
  }
}

function planPlacements(input: PublishInputs, spaceIdFor: Map<string, string>): PlacementChange[] {
  const cellToSpaceKey = new Map<CellKey, string>();
  for (const space of input.derived.spaces) {
    for (const cell of space.cells) cellToSpaceKey.set(cell, space.key);
  }

  // A trap/feature link with no space at all still has to land somewhere a
  // placement can point at, so it falls back to the site itself — unlike a
  // "note" link, whose spaceRef stays null because nothing gets written for
  // it (encounters and notes carry their own location column).
  const resolveSpaceRef = (spaceKey: string | null): SpaceRef => {
    if (spaceKey === null) return { kind: "existing", spaceId: input.siteId };
    const id = spaceIdFor.get(spaceKey);
    if (id !== undefined) return refToSpaceRef(id);
    return input.roomsOnAsk ? { kind: "existing", spaceId: input.siteId } : { kind: "created", spaceKey };
  };

  const changes: PlacementChange[] = [];

  // Existing placements: keep in place, reanchor to the room that now holds
  // their cell, or — if that cell belongs to no room any more — lost-room.
  for (const placement of input.placements) {
    const kind = placementKind(placement);
    if (kind !== "trap" && kind !== "dungeon_feature") {
      // Roll tables and loot tables never rode a cell — CellMetadata has no
      // field for either — so a re-publish never touches them.
      changes.push({ kind: "keep", placement });
      continue;
    }

    if (placement.source_cell_key !== null) {
      const spaceKey = cellToSpaceKey.get(placement.source_cell_key) ?? null;
      if (spaceKey === null) {
        // One the site itself holds (its cell was never in a room) has no room to lose.
        if (placement.location_id === input.siteId) {
          changes.push({ kind: "keep", placement });
          continue;
        }
        changes.push({ kind: "lost-room", placement });
        continue;
      }
      const spaceRef = resolveSpaceRef(spaceKey);
      const resolvedId = spaceRef.kind === "existing" ? spaceRef.spaceId : createdRef(spaceRef.spaceKey);
      if (resolvedId === placement.location_id) {
        changes.push({ kind: "keep", placement });
      } else {
        changes.push({ kind: "reanchor", placement, spaceRef });
      }
      continue;
    }

    // No cell key yet (added from the room sheet, or a stale room-level
    // entry). If a link on the map now names this same entity inside this
    // placement's own room, the write path can finally give it a cell —
    // that's a reanchor (of the cell, not the room), never a plain keep.
    const entityId = entityIdOf(placement)!;
    const matchingLink = input.derived.links.find((link) => {
      if (link.metadata.trap_id !== entityId && link.metadata.feature_id !== entityId) return false;
      const spaceRef = resolveSpaceRef(link.spaceKey);
      return spaceRef.kind === "existing" && spaceRef.spaceId === placement.location_id;
    });
    if (matchingLink) {
      changes.push({ kind: "reanchor", placement, spaceRef: { kind: "existing", spaceId: placement.location_id } });
    } else {
      changes.push({ kind: "keep", placement });
    }
  }

  // Trap/feature links with no placement anywhere in the site carrying that
  // entity + cell (by the same matching rule, run in reverse) → create.
  const fields: ReadonlyArray<[PlacementTargetKind, (m: CellMetadata) => string | undefined]> = [
    ["trap", (m) => m.trap_id],
    ["dungeon_feature", (m) => m.feature_id],
  ];
  for (const link of input.derived.links) {
    for (const [targetKind, read] of fields) {
      const entityId = read(link.metadata);
      if (!entityId) continue;
      const matched = input.placements.some((p) => {
        if (entityIdOf(p) !== entityId) return false;
        if (p.source_cell_key === link.cellKey) return true;
        if (p.source_cell_key === null) {
          const spaceRef = resolveSpaceRef(link.spaceKey);
          return spaceRef.kind === "existing" && spaceRef.spaceId === p.location_id;
        }
        return false;
      });
      if (!matched) {
        changes.push({ kind: "create", link, target: { kind: targetKind, id: entityId }, spaceRef: resolveSpaceRef(link.spaceKey) });
      }
    }
  }

  // Encounter/note links never write a placement — reported for the modal only.
  for (const link of input.derived.links) {
    if (link.metadata.encounter_id || link.metadata.note_id) {
      changes.push({ kind: "note", link, spaceRef: link.spaceKey === null ? null : resolveSpaceRef(link.spaceKey) });
    }
  }

  changes.sort((a, b) => {
    const ak = placementChangeCellKey(a);
    const bk = placementChangeCellKey(b);
    if (ak === null && bk === null) return 0;
    if (ak === null) return 1;
    if (bk === null) return -1;
    return compareByCell(ak, bk);
  });

  return changes;
}

// ── Entry point ──────────────────────────────────────────────────────────

export function planPublish(input: PublishInputs): PublishPlan {
  const { changes: spaces, spaceIdFor } = planSpaces(input);
  const ways = planWays(input, spaceIdFor);
  const placements = planPlacements(input, spaceIdFor);

  return {
    spaces,
    ways,
    placements,
    summary: {
      newRooms: spaces.filter((c) => c.kind === "create").length,
      boundRooms: spaces.filter((c) => c.kind === "bind").length,
      regionUpdates: spaces.filter((c) => c.kind === "update").length,
      newDoors: ways.filter((c) => c.kind === "create").length,
      doorUpdates: ways.filter((c) => c.kind === "update").length,
      heldSpaces: spaces.filter((c) => c.kind === "held").length,
      heldWays: ways.filter((c) => c.kind === "held").length,
      noRoomWays: ways.filter((c) => c.kind === "no-room").length,
      orphans: spaces.filter((c) => c.kind === "orphan").length,
      reanchored: placements.filter((c) => c.kind === "reanchor").length,
    },
  };
}
