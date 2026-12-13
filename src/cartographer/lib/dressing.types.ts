// Dressing: the shared library of top-down props a DM places on a Cartographer
// map (epic #1062). Rows live in `library_dressing`.

import type { SwayMotion, TileLight } from "@/cartographer/public/lib/packSchema";
import type { Tables } from "../../types/database.generated.ts";

export type DressingGroup =
  | "furniture"
  | "containers"
  | "loot"
  | "remains"
  | "tavern"
  | "workshop"
  | "arcane"
  | "religious"
  | "camp"
  | "prison"
  | "outdoor"
  | "crossings"
  | "vermin";

/** Picker order, with the label each group shows. */
export const DRESSING_GROUPS: ReadonlyArray<{ key: DressingGroup; label: string }> = [
  { key: "furniture", label: "Furniture" },
  { key: "containers", label: "Containers" },
  { key: "loot", label: "Loot" },
  { key: "remains", label: "Remains" },
  { key: "tavern", label: "Tavern and kitchen" },
  { key: "workshop", label: "Workshop" },
  { key: "arcane", label: "Arcane" },
  { key: "religious", label: "Religious" },
  { key: "camp", label: "Camp and travel" },
  { key: "prison", label: "Prison" },
  { key: "outdoor", label: "Outdoor" },
  { key: "crossings", label: "Bridges and walkways" },
  { key: "vermin", label: "Vermin" },
];

/**
 * A library prop, as `library_dressing` holds it, without its timestamps. Column notes:
 *
 * - `id`: text id, e.g. `dressing_long_table`.
 * - `footprint_w` / `footprint_h`: footprint in cells (1..4), before any rotation.
 * - `image_url`: null until the art is painted: the editor draws a footprint placeholder.
 * - `source`: `content_sources` key of the book this prop belongs to.
 * - `flat`: lies on the floor (a rug, a bloodstain, a body): the map draws it only an occlusion rim, never a cast
 *   shadow, which would lift it off the ground (#1065).
 * - `light`: the light this prop gives (a lantern, a campfire), or null for none. Read from the art by the art pipeline.
 * - `sway`: how the prop sways in the live battle map (#1073), or null to stand still.
 */
export type LibraryDressing = Omit<
  Tables<"library_dressing">,
  "group_key" | "light" | "sway" | "created_at" | "updated_at"
> & {
  group_key: DressingGroup;
  light: TileLight | null;
  sway: SwayMotion | null;
};
