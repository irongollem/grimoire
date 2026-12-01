import { itemRefColumns } from "@/lib/itemRef";
import type { LootPlacementWrite } from "./importSweep";

/**
 * The rows an import writes for the loot it placed. `refs` are the references to write, in the same order: what was matched, on a
 * base where the item comes on several. A library pick is stored as a reference, never cloned: the id's shape decides which of the
 * two columns carries it. `home` is exactly one of the two shapes `loot_placements_one_home` / `loot_placements_beat_pair` allow.
 */
export function lootPlacementRows(placements: readonly LootPlacementWrite[], refs: readonly string[]) {
  return placements.map((placement, i) => ({
    campaign_id: placement.campaign_id,
    kind: placement.kind,
    ...itemRefColumns(refs[i]),
    quantity: placement.quantity,
    label: placement.label,
    beat_id: "beat_id" in placement.home ? placement.home.beat_id : null,
    quest_id: "beat_id" in placement.home ? placement.home.quest_id : null,
    location_id: "location_id" in placement.home ? placement.home.location_id : null,
  }));
}
