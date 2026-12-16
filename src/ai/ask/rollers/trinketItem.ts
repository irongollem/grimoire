import type { RolledPart } from "@/lib/ask/askRoll";
import type { ItemInsert } from "@/types/item.types";

/** The longest item name a trinket's line may keep whole; a longer line is cut at its first comma or semicolon. */
export const TRINKET_NAME_LIMIT = 60;

/** An item's name from a trinket's line: the whole line when short, else up to the first comma or semicolon, else the first words that fit. */
export function trinketName(line: string): string {
  const text = line.trim();
  if (text.length <= TRINKET_NAME_LIMIT) return text;
  const cut = text.search(/[,;]/);
  if (cut > 0 && cut <= TRINKET_NAME_LIMIT) return text.slice(0, cut).trim();
  const words = text.slice(0, TRINKET_NAME_LIMIT + 1);
  const space = words.lastIndexOf(" ");
  return (space > 0 ? words.slice(0, space) : words.slice(0, TRINKET_NAME_LIMIT)).replace(/[\s,;:.-]+$/, "");
}

/** The smallest item the items table takes: mundane gear named by the line, described by the whole line, no model behind it. */
export function trinketItem(parts: readonly RolledPart[], campaignId: string): ItemInsert {
  const line = (parts.find((p) => p.key === "trinket")?.value ?? "").trim();
  return {
    campaign_id: campaignId,
    name: trinketName(line),
    item_type: "gear",
    rarity: "mundane",
    subtype: null,
    requires_attunement: false,
    attunement_requirements: null,
    weight: null,
    cost: null,
    damage_rolls: null,
    armor: null,
    mechanics: {},
    properties: [],
    charges: null,
    recharge: null,
    description: line,
    source: null,
    tags: [],
    image_url: null,
    is_arcane_focus: false,
    curse_description: null,
    // A rolled trinket is a table's word, not a model's (ruling Q3).
    ai_provenance: null,
  };
}
