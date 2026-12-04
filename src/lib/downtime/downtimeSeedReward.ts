import type { NpcInsert } from "@/types/npc.types";
import { art } from "@/data/downtimeArt";
import type { ItemInsert } from "@/types/item.types";
import type { NoteInsert } from "@/types/notes.types";
import type {
  DowntimeSeedItem,
  DowntimeSeedNote,
  DowntimeSeedNpc,
} from "@/types/downtime.types";
import { nobodyAudience } from "@/lib/reveal";
import { deriveWornSlot } from "@/lib/inventory/wornSlot";
import { markdownToTiptapJson } from "@/lib/tiptap/markdownToTiptap";

/**
 * Turn a system seed into a real, private, editable campaign row (#486, Phase 2).
 *
 * Each builder returns the insert payload *minus* `campaign_id` — the resolve
 * mutation stamps that. The clone is an ordinary entity the DM owns outright:
 * rename it, rewrite it, delete it. Nothing marks it as seeded, because after
 * this moment it isn't.
 *
 * A resolved draw mints campaign *content* (an NPC, an item, a note); it never
 * mutates a character. Anything that touches a player's sheet — coin, HP, a
 * condition — travels as a `proposed_effect` the DM ticks, not as a side effect
 * of cloning the reward.
 */

/**
 * Seed contacts are hidden from players by default (`audience: "nobody"`):
 * the DM decides when a new face becomes known to the table.
 */
export function npcInsertFromSeed(npc: DowntimeSeedNpc): Omit<NpcInsert, "campaign_id"> {
  return {
    name: npc.name,
    race: npc.race,
    alignment: npc.alignment,
    age: null,
    occupation: npc.occupation,
    appearance: npc.appearance,
    personality: npc.personality,
    voice: null,
    backstory: npc.backstory,
    notes: null,
    status: "alive",
    relationship: npc.relationship,
    // Canonical seed art (downtime-images/srd/…), shared by every campaign that
    // draws this seed. Null until the artwork ships.
    portrait_url: npc.portrait === null ? null : art(npc.portrait),
    cutout_url: null,
    disguise_name: null,
    disguise_portrait_url: null,
    is_revealed: true,
    tags: npc.tags ? [...npc.tags] : [],
    stat_block: null,
    scriptorium_doc_id: null,
    audience: "nobody",
    audience_members: [],
    player_visible_fields: [],
  };
}

/**
 * A minted item is a private campaign entry, not a canonical/SRD row, so it
 * never belongs in a `*_canonical` table and never lands under the `srd/`
 * prefix (the old `is_canonical` flag was replaced by that split in
 * 20260730000010). The seed
 * supplies flavour; everything else takes a mundane, un-magical default the DM
 * can dress up.
 */
export function itemInsertFromSeed(item: DowntimeSeedItem): Omit<ItemInsert, "campaign_id"> {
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
    image_url: item.image === null ? null : art(item.image),
    is_arcane_focus: false,
    curse_description: null,
  };
}

/**
 * A minted note. The seed authors Markdown; `notes.content` wants Tiptap JSON,
 * so we convert here — a seed never hand-writes the editor's document shape.
 * Hidden from players by default; the DM shares it when the fiction earns it.
 */
export function noteInsertFromSeed(note: DowntimeSeedNote): Omit<NoteInsert, "campaign_id"> {
  return {
    title: note.title,
    content: markdownToTiptapJson(note.body),
    tags: [...note.tags],
    session_id: null,
    is_pinned: false,
    ...nobodyAudience(),
    session_start_year: null,
    session_start_month: null,
    session_start_day: null,
    session_end_year: null,
    session_end_month: null,
    session_end_day: null,
    session_real_date: null,
    linked_calendar_event_id: null,
  };
}
