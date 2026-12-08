// A downtime seed's item as a row of the campaign's items: minted by the DM's resolve in the app
// (`useDowntime.ts`) and by the narrator's table on a kept turn (`agent-turn/downtimeIo.ts`, #1222 story 11), so
// both make the same row. Imported by the edge functions too, so its imports are relative and carry the extension,
// and the picture's URL comes from the caller: `art()` in the app, the storage's public URL at the table.

import type { ItemInsert } from "../../types/item.types.ts";
import type { DowntimeSeedItem } from "../../types/downtime.types.ts";
import { deriveWornSlot } from "../inventory/wornSlot.ts";

/**
 * A minted item is a private campaign entry, not a canonical/SRD row, so it never belongs in a `*_canonical` table
 * and never lands under the `srd/` prefix (the old `is_canonical` flag was replaced by that split in
 * 20260730000010). The seed supplies flavour; everything else takes a mundane, un-magical default the DM can dress
 * up. `artUrl` turns the seed's picture name into its URL.
 */
export function itemInsertFromSeed(item: DowntimeSeedItem, artUrl: (name: string) => string): Omit<ItemInsert, "campaign_id"> {
  return {
    name: item.name,
    item_type: item.item_type,
    subtype: item.subtype,
    rarity: item.rarity,
    requires_attunement: item.requires_attunement,
    attunement_requirements: null,
    weight: item.weight,
    cost: item.cost,
    damage_rolls: null,
    armor: null,
    mechanics: {},
    properties: [],
    charges: null,
    recharge: null,
    description: item.description,
    source: null,
    tags: [...item.tags],
    worn_slot: deriveWornSlot({ name: item.name, item_type: item.item_type, subtype: item.subtype, tags: item.tags }),
    // Canonical seed art (downtime-images/srd/…). Null until the artwork ships.
    image_url: item.image === null ? null : artUrl(item.image),
    is_arcane_focus: false,
    curse_description: null,
  };
}
