/**
 * The shelf's AI rows (#1449): every generator a DM can start from nothing and that has no analog twin, opening the card
 * its page's Generate button opens. NPC, Tavern, Shop, Hoard and the Wilderness encounter are not here: they are analog rows (`analogRows`), shown at every stop. A generator
 * that works on an existing record (`fill`, or a `target`) or in its own screen is not here either.
 */
import type { Component } from "vue";
import { ASK_GENERATORS, type AskGenerator } from "@edge-shared/agent/askContract";
import {
  IconGenerate,
  IconMonster,
  IconMusic,
  IconNavCodex,
  IconNavDungeonCraft,
  IconNavEncounters,
  IconNavFactions,
  IconNavAtlas,
  IconNavItemVault,
  IconNavNpcs,
  IconNavPantheon,
  IconNavQuests,
  IconNavScriptorium,
  IconNavSpellbook,
  IconNavWorkshop,
} from "@/lib/icons";
import { ANALOG_GENERATORS } from "@/lib/familiarShelf/analogRows";
import type { ShelfSource } from "@/lib/familiarShelf/shelf";

/** NPC, Tavern, Shop, Hoard and the Wilderness encounter have their own analog rows (`analogRows`), so they are not listed a second time here. */
const ANALOG = ANALOG_GENERATORS;

/** The first rows shown, in this order; the rest follow in the catalogue's own. */
const FIRST = ["monster", "spell", "quest_hooks", "music_track"];

/** Where the catalogue's noun is not the word for a list of things to make. */
const LABELS: Readonly<Record<string, string>> = {
  quest_hooks: "Quest hooks",
  music_track: "Music",
  class_feature: "Class ability",
  house_rule: "House rule",
  dungeon_feature: "Dungeon feature",
};

const ICONS: Readonly<Record<string, Component>> = {
  npc: IconNavNpcs,
  monster: IconMonster,
  spell: IconNavSpellbook,
  quest_hooks: IconNavQuests,
  music_track: IconMusic,
  item: IconNavItemVault,
  faction: IconNavFactions,
  location: IconNavAtlas,
  deity: IconNavPantheon,
  encounter: IconNavEncounters,
  species: IconNavCodex,
  background: IconNavCodex,
  class: IconNavCodex,
  subclass: IconNavCodex,
  class_feature: IconNavCodex,
  house_rule: IconNavCodex,
  recipe: IconNavWorkshop,
  roll_table: IconNavDungeonCraft,
  loot_table: IconNavDungeonCraft,
  dungeon_feature: IconNavDungeonCraft,
  trap: IconNavDungeonCraft,
  puzzle: IconNavDungeonCraft,
  scriptorium_draft: IconNavScriptorium,
};

const startsFromNothing = (g: AskGenerator) => (g.ending === "record" || g.ending === "review") && g.target === undefined;
const rank = (g: AskGenerator) => (FIRST.includes(g.id) ? FIRST.indexOf(g.id) : FIRST.length);
const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export const generatorRows: ShelfSource = ({ canAskInWords, offers, openGenerator }) => {
  if (!canAskInWords) return [];
  // `filter` hands back a copy, so sorting it leaves the catalogue's order alone.
  return ASK_GENERATORS.filter((g) => startsFromNothing(g) && !ANALOG.includes(g.id) && (!g.fiveE || offers("stat-blocks")))
    .sort((a, b) => rank(a) - rank(b))
    .map((g) => ({
      id: g.id,
      group: "make",
      label: LABELS[g.id] ?? (g.noun === "NPC" ? g.noun : capitalised(g.noun)),
      ai: true,
      icon: ICONS[g.id] ?? IconGenerate,
      open: () => openGenerator(g.id),
    }));
};
