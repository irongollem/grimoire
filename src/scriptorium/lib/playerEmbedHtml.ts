/*
 * What a PLAYER sees of an `entityEmbed` in a shared handout (#970).
 *
 * Every function here takes a row from a player-gated projection (or, for a
 * spell, public rules content) and emits only what that row holds. None of
 * them is the DM formatter in scriptoriumImport.ts, which prints the true
 * name, the whole portrait set and the lore of a row it was handed unscoped.
 * Each wraps its output in the same `sc-*` classes the DM formatter uses for
 * that entity type so the theme CSS styles it identically, and portraits go
 * through entityArtFiguresHtml so the node's showArt/art options still apply
 * afterwards (applyEmbedNodeOptions).
 *
 * `null` means "this reader may not see it": the caller renders nothing at
 * all, not a marker (hidden things do not exist for a player).
 */
import { escapeHtml } from "@/lib/escapeHtml";
import { entityArtFiguresHtml } from "@/scriptorium/lib/entityArt";
import { formatEntityEmbedBodyHtml, richTextOrPlain } from "@/scriptorium/public/lib/scriptoriumImport";
import { LOCATION_TYPE_LABELS, type Location } from "@/types/location.types";
import type { PlayerVisibleMonster } from "@/types/monster.types";
import type { PlayerNpc } from "@/types/npc.types";
import type { Item } from "@/types/item.types";
import type { Quest } from "@/types/quest.types";
import type { Deity } from "@/types/deity.types";
import type { Faction } from "@/types/faction.types";
import type { Species } from "@/types/species.types";
import type { CustomSubclass } from "@/levelup/customTypes";
import type { ClassFeature } from "@/types/feature.types";
import type { Spell } from "@/types/spell.types";
import type { ScriptoriumTheme } from "@/scriptorium/public/types";
import { canonEmbedHtml } from "@/scriptorium/lib/canonEmbedHtml";
import type { PlayerWorld } from "@/composables/canon/usePlayerCanon";

/** Name heading, the portrait if revealed, and a species · occupation line if
 *  revealed. A name the player has not been given means the NPC is absent. */
export function playerNpcHtml(
  npc: Pick<PlayerNpc, "name" | "portrait_url" | "race" | "occupation">,
): string | null {
  if (!npc.name) return null;
  let html = `<h1>${escapeHtml(npc.name)}</h1>\n`;
  // Only the picture: a cutout could be the true face of a disguised NPC
  // whose projection swapped the portrait to its cover.
  html += entityArtFiguresHtml({ picture: npc.portrait_url, cutout: null, alt: npc.name });
  const line = [npc.race, npc.occupation].filter((v): v is string => !!v).map(escapeHtml).join(" · ");
  if (line) html += `<p><em>${line}</em></p>\n`;
  return html;
}

/**
 * A discovered monster. With its stats revealed it is the full stat block, as
 * the player bestiary shows; without, only name, picture and the size/type
 * line, because `reveal_stats` is what gates the numbers. The row's DM notes
 * and description are blanked first: the formatter prints both and neither is
 * something a handout should hand over.
 */
export function playerMonsterHtml(
  monster: PlayerVisibleMonster,
  revealStats: boolean,
  theme: ScriptoriumTheme,
): string {
  const { stat_block: statBlock } = monster;
  if (revealStats && statBlock) {
    return formatEntityEmbedBodyHtml(
      { type: "monster", monster: { ...monster, stat_block: statBlock, notes: null, description: null } },
      theme,
    );
  }
  let html = `<h1>${escapeHtml(monster.name)}</h1>\n`;
  html += entityArtFiguresHtml({ picture: monster.image_url, cutout: monster.cutout_url, alt: monster.name });
  const typeLine = [monster.size, monster.monster_type].filter(Boolean).join(" ");
  if (typeLine) html += `<p><em>${escapeHtml(typeLine)}</em></p>\n`;
  return html;
}

/** A shared place: its name and kind, and its description only once the DM
 *  has shared that too (`is_description_shared`). Notes never appear. */
export function playerLocationHtml(
  location: Pick<Location, "name" | "location_type" | "description" | "is_description_shared">,
): string {
  let html = `<h1>${escapeHtml(location.name)}</h1>\n`;
  html += `<p><em>${escapeHtml(LOCATION_TYPE_LABELS[location.location_type])}</em></p>\n`;
  if (location.is_description_shared && location.description) html += richTextOrPlain(location.description);
  return html;
}

/** A quest the player can already see: its title and one-line summary, which
 *  the schema documents as player-facing. No objectives, giver or place. */
export function playerQuestHtml(quest: Pick<Quest, "title" | "summary">): string {
  let html = `<h1>${escapeHtml(quest.title)}</h1>\n`;
  if (quest.summary) html += `<p>${escapeHtml(quest.summary)}</p>\n`;
  return html;
}

/** Spell text is rules content, not a secret, so the ordinary formatter is
 *  fine for a row the player could read anyway. */
export function playerSpellHtml(spell: Spell): string {
  return formatEntityEmbedBodyHtml({ type: "spell", spell });
}

/** An item the player's own projection already returned (unidentified gating
 *  applied there). The DM-only curse text is dropped regardless. */
export function playerItemHtml(item: Item): string {
  return formatEntityEmbedBodyHtml({ type: "item", item: { ...item, curse_description: null, dm_notes: null }, spells: [] });
}

/** A deity the player may already read (its `audience` includes their
 *  character). The deity has no DM-only field, so the ordinary formatter prints
 *  nothing a player lacks; the row only reaches here if RLS let it through. */
export function playerDeityHtml(deity: Deity): string {
  return formatEntityEmbedBodyHtml({ type: "deity", deity });
}

/** A faction from `get_player_visible_factions`, whose DM-only secret blocks the
 *  server already stripped from the description. */
export function playerFactionHtml(faction: Faction): string {
  return formatEntityEmbedBodyHtml({ type: "faction", faction });
}

/** Species are rules text the campaign's players can read. */
export function playerSpeciesHtml(species: Species, traits: ReadonlyMap<string, ClassFeature>): string {
  return formatEntityEmbedBodyHtml({ type: "species", species, traits });
}

/** A subclass and its features, which a campaign member can read. */
export function playerSubclassHtml(
  subclass: CustomSubclass,
  features: ClassFeature[],
  spellNames: Record<string, string>,
): string {
  return formatEntityEmbedBodyHtml({ type: "subclass", subclass, features, spellNames });
}

/**
 * A truth or a piece of lore the player has been told, as the canon tab shows it: lore with only the passages this
 * player was told. Null for anything else, including an id the player's read lacks (a truth only others know, a
 * secret, a force): the caller renders nothing at all.
 */
export function playerCanonHtml(
  world: PlayerWorld,
  id: string,
  dateLabel: (year: number, month: number | null, day: number | null) => string,
): string | null {
  const truth = [...world.known, ...world.onlyMine].find((e) => e.id === id);
  if (truth) return canonEmbedHtml({ kind: "truth", title: truth.title });
  const lore = world.lore.find((l) => l.entry.id === id);
  if (!lore) return null;
  const { entry } = lore;
  return canonEmbedHtml({
    kind: "lore",
    title: entry.title,
    loreKind: entry.lore_kind,
    date: entry.world_year === null ? null : dateLabel(entry.world_year, entry.world_month, entry.world_day),
    body: entry.body,
    passages: lore.passages.map((p) => ({ title: p.title, body: p.body })),
  });
}
