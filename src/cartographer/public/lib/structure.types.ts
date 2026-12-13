// ── What a drawing means: the derived structure (#868) ───────────────────────
//
// The Cartographer stores a picture's worth of cells. Publish to Atlas needs
// the *structure* behind it — which cells form a space, which edges are ways
// out, what an annotation names, which cell metadata rides along — and this
// file is the contract between the two halves that produce and consume it:
//
//   src/cartographer/public/lib/structure.ts   derives a `DerivedStructure` from a
//                                   `DungeonMap` (flood fill cut at every edge
//                                   segment and every solid block, door edges
//                                   between two spaces, stairs, annotations,
//                                   cell links)
//   src/cartographer/lib/publish.ts    reconciles it against what the Atlas
//                                   already holds and produces a plan the
//                                   review modal shows and the write path
//                                   applies
//
// Everything here is in the map's OWN cell space (the Cartographer's
// `CellKey`), not the baked image's. `grid_calibration.origin_cell_x/y` is
// what relates the two, and the publish writes it, so the Atlas's regions
// use the same keys as the drawing and the same keys as `CellMetadata`.
//
// Keys (`DerivedSpace.key` etc.) are stable within ONE derivation only. They
// are for joining the parts of a structure to each other — a way out names
// the two spaces it joins — never for reconciling across publishes. That is
// what `signature` (a space) and `edgeKey` (a way out) are for.

import type { CellKey, CellMetadata } from "@/types/dungeonMap.types";
import type { DoorSegment } from "@/types/locationDoor.types";

export interface DerivedSpace {
  /** `s:<lowest cell key>` — stable within this derivation. */
  key: string;
  /** Sorted, unique. */
  cells: CellKey[];
  /** `cellSignature(cells)` — the identity a re-publish reconciles on. */
  signature: string;
  /** The loop of lines that bounds the room (cell units): walls, doors, the brushed curve, plain floor edges. `cells`
   *  are the squares whose middle falls inside it. */
  outline: [number, number][];
  /** Text of the first annotation whose cell lies inside this space, or
   *  null. "Throne Room" typed once in the editor is the room's name. */
  name: string | null;
  /** Where the name came from; the region's `derived_from` when created. */
  nameSource: "annotation" | null;
}

export interface DerivedWay {
  /** Canonical NW edge (`edges.ts`) for a way on a grid line, or the wall's uuid for a way cut into an angled wall;
   *  either is `location_doors.edge_key`. */
  edgeKey: string;
  /** The line the door covers, in cell units: `gridEdgeSegment(edgeKey)` for a grid edge, the wall's own `[a, b]` for an
   *  angled one. Always set; it is what `location_doors.segment` stores for a uuid key. */
  segment: DoorSegment;
  /** `doorClosed` → `door`, `doorOpen` → `arch`. */
  kind: "door" | "arch";
  /** The derived space on the `+` side of the line (the side `(-dy, dx)` points to; for a grid edge, the cell that owns
   *  it). Null together with `toKey`: the drawing has no painted floor either side (a picture with only walls over it),
   *  so the site's own rooms decide at publish. Both are strings or both are null, never one of each. */
  fromKey: string | null;
  /** The derived space on the other side; null exactly when `fromKey` is. */
  toKey: string | null;
}

export interface DerivedStair {
  cellKey: CellKey;
  direction: "up" | "down";
  /** The space containing the cell, or null when the stair sits on a cell
   *  no space claims. Its far end is never guessed — the review asks. */
  spaceKey: string | null;
}

export interface DerivedLink {
  cellKey: CellKey;
  /** The space containing the cell, or null — a link on a corridor cell no
   *  space claims still publishes, as a room-less note the review lists. */
  spaceKey: string | null;
  metadata: CellMetadata;
}

export interface DerivedStructure {
  spaces: DerivedSpace[];
  ways: DerivedWay[];
  stairs: DerivedStair[];
  links: DerivedLink[];
}
