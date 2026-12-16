import type { Component } from "vue";
import type { GameFeature } from "@/systems/registry";
import type { SpellSlotEntry } from "@/types/party.types";
import {
  IconNetwork,
  IconNavAtlas,
  IconNavBestiary,
  IconNavCalendar,
  IconNavCharacterSheet,
  IconNavDashboard,
  IconNavFactions,
  IconNavFallen,
  IconNavHearth,
  IconNavInterlude,
  IconNavItemVault,
  IconNavParty,
  IconNavQuests,
  IconNavReliquary,
  IconNavSpellbook,
  IconNavWorkshop,
} from "@/lib/icons";

export type PlayerNavGroupId = "play" | "world" | "rules" | "between" | "foot";

export interface PlayerNavGroup {
  id: PlayerNavGroupId;
  /** Absent for the foot, which is set apart by where it sits rather than by a heading. */
  label?: string;
}

/** The sidebar's sections, in the order they are drawn (#1437 y5). */
export const PLAYER_NAV_GROUPS: readonly PlayerNavGroup[] = [
  { id: "play", label: "Play" },
  { id: "world", label: "World" },
  { id: "rules", label: "Rules" },
  { id: "between", label: "Between sessions" },
  { id: "foot" },
];

export interface PlayerNavItem {
  /** Stable identity, what a saved tab order stores. `to` may change; this may not. */
  id: string;
  to: string;
  label: string;
  icon: Component;
  /** Which section of the sidebar lists it. The bar and the More grid stay one flat, saved order. */
  group: PlayerNavGroupId;
  /**
   * Hides this tab when the named optional rule is disabled for the campaign,
   * mirroring `NavItem.ruleKey` on the DM sidebar. Without it a player keeps
   * seeing a portal tab for a module the DM has switched off.
   */
  ruleKey?: string;
  /**
   * Hides this tab when the campaign's game system does not offer the feature
   * (#934). Untagged tabs are neutral and show in every system.
   */
  feature?: GameFeature;
  /** Available even when no campaign membership is currently active. */
  standalone?: boolean;
}

// Uses the hand-drawn custom nav glyphs (IconNav*) so the player portal matches
// the DM nav. Inventory reuses the Item Vault glyph and Journal reuses the
// Quests glyph (no dedicated backpack/journal glyph exists).
export const ALL_PLAYER_NAV: PlayerNavItem[] = [
  { id: "hearth", to: "/play", label: "Hearth", icon: IconNavHearth, group: "play" },
  { id: "character", to: "/play/character", label: "Character", icon: IconNavCharacterSheet, group: "play", feature: "party" },
  { id: "spells", to: "/play/spells", label: "Spellbook", icon: IconNavSpellbook, group: "play", feature: "spellbook" },
  { id: "journal", to: "/play/journal", label: "Journal", icon: IconNavQuests, group: "play" },
  { id: "inventory", to: "/play/inventory", label: "Inventory", icon: IconNavItemVault, group: "play", feature: "party" },
  { id: "calendar", to: "/play/calendar", label: "Calendar", icon: IconNavCalendar, group: "world" },
  // No `feature`: People holds the NPC ledger, which every system has. The party
  // strip inside it hides itself where the system has no party (#934).
  { id: "party", to: "/play/party", label: "People", icon: IconNavParty, group: "world" },
  // The wall outlives a membership, so it stays reachable with no active campaign (#982).
  { id: "fallen", to: "/play/fallen", label: "Hall of the Fallen", icon: IconNavFallen, group: "foot", standalone: true },
  { id: "crafting", to: "/play/crafting", label: "Workshop", icon: IconNavWorkshop, group: "between", ruleKey: "crafting" },
  { id: "downtime", to: "/play/downtime", label: "Interlude", icon: IconNavInterlude, group: "between", ruleKey: "downtime" },
  { id: "atlas", to: "/play/atlas", label: "Atlas", icon: IconNavAtlas, group: "world" },
  { id: "bestiary", to: "/play/bestiary", label: "Bestiary", icon: IconNavBestiary, group: "rules", feature: "bestiary" },
  { id: "rules", to: "/play/rules", label: "Reliquary", icon: IconNavReliquary, group: "rules", feature: "reliquary" },
  { id: "factions", to: "/play/factions", label: "Factions", icon: IconNavFactions, group: "world" },
  // What the character knows of the world's ties, focus-first (#1084).
  { id: "web", to: "/play/web", label: "World web", icon: IconNetwork, group: "world" },
  // The cross-campaign character pool (#730). Last by default so it lives in
  // the More sheet for players mid-campaign; for a player with no campaign
  // membership it is the only tab (see usePlayerNavPrefs). Reuses the DM
  // dashboard glyph — home is home.
  { id: "home", to: "/play/home", label: "Home", icon: IconNavDashboard, group: "foot", standalone: true },
];

/**
 * Whether a character casts from slots of their own. Spells granted by a feat or species come without slots, and a temporary
 * slot (handed to the character for a while) is not what they are.
 */
export function isCaster(slots: readonly SpellSlotEntry[]): boolean {
  return slots.some((slot) => slot.pool !== "temporary" && slot.max > 0);
}

// The tabs that lead the bar (#1437 y4); the rest follow in ALL_PLAYER_NAV's order.
const CASTER_LEAD: readonly string[] = ["hearth", "character", "spells", "inventory", "journal"];
const NON_CASTER_LEAD: readonly string[] = ["hearth", "character", "inventory", "journal", "spells"];

/** The tab order before the player has chosen one: everyone gets Inventory near the front, a caster Spellbook before it. */
export function defaultPlayerNav(caster: boolean): PlayerNavItem[] {
  const lead = caster ? CASTER_LEAD : NON_CASTER_LEAD;
  return [
    ...lead.flatMap((id) => ALL_PLAYER_NAV.filter((item) => item.id === id)),
    ...ALL_PLAYER_NAV.filter((item) => !lead.includes(item.id)),
  ];
}

/**
 * Whether a nav tab is the current page. `/play` (Hearth) is exact, because
 * every player route lives under it; the rest match their own subtree, on a
 * segment boundary so `/play/character` never lights for `/play/characterfoo`.
 */
export function isNavItemActive(to: string, path: string): boolean {
  if (to === "/play") return path === "/play";
  return path === to || path.startsWith(to + "/");
}

/**
 * Whether a tab shows for a system. The one rule behind the portal's tab bar
 * and its saved order, so a tab a system lacks is absent from both.
 */
export function playerNavItemOffered(item: PlayerNavItem, offers: (feature: GameFeature) => boolean): boolean {
  return item.feature === undefined || offers(item.feature);
}

/**
 * The items as the sidebar lists them: by group, each group keeping the order it was given in (the player's saved order), and no
 * group that has nothing to show.
 */
export function groupPlayerNav(items: readonly PlayerNavItem[]): (PlayerNavGroup & { items: PlayerNavItem[] })[] {
  return PLAYER_NAV_GROUPS.map((group) => ({ ...group, items: items.filter((item) => item.group === group.id) })).filter(
    (group) => group.items.length > 0,
  );
}

/**
 * Whether something new sits behind More, past the `pinned` tabs. What waits on the Hearth counts as new there, since a
 * saved order can put the Hearth behind More, which then has to say what its badge would.
 */
export function unreadBehindMore(unreadPaths: readonly string[], waiting: number, pinned: readonly PlayerNavItem[]): boolean {
  const newPaths = waiting > 0 ? [...unreadPaths, "/play"] : unreadPaths;
  return newPaths.some((path) => !pinned.some((item) => item.to === path));
}

export const MOBILE_NAV_SLOTS = 4;
export const TABLET_NAV_SLOTS = 7;
