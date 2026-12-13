import {
  IconBrush,
  IconNetwork,
  IconNavAtlas,
  IconNavBestiary,
  IconNavCalendar,
  IconNavCardForge,
  IconNavCartographer,
  IconNavCharacterSheet,
  IconNavCodex,
  IconNavDashboard,
  IconNavDungeonCraft,
  IconNavEncounters,
  IconNavFactions,
  IconNavGallery,
  IconNavSessions,
  IconNavHeroes,
  IconNavBookNook,
  IconNavCanon,
  IconNavInterlude,
  IconNavItemVault,
  IconNavMint,
  IconNavNotes,
  IconNavNpcs,
  IconNavPantheon,
  IconNavParty,
  IconNavQuests,
  IconNavReliquary,
  IconNavScriptorium,
  IconNavSettings,
  IconNavSimulacrum,
  IconNavSoundboard,
  IconNavSpellbook,
  IconNavTable,
  IconNavWorkshop,
} from "@/lib/icons";
import type { Component } from "vue";
import type { GameFeature } from "@/systems/registry";

export interface NavItem {
  label: string;
  to: string;
  icon: Component;
  description: string;
  /** Plain words for a page whose name is a brand of ours ("tokens" for The Mint), so Look up finds it (#1437). */
  aliases?: readonly string[];
  /**
   * What one record on the page is called, for Look up's "New {singular}" (#1437). Set it only where `${to}/new`
   * is a route and that page holds the plan limit itself: the action skips the list page's `useCreateGate`.
   */
  singular?: string;
  /** Marks a section still in beta in the DM navigation. */
  beta?: boolean;
  /**
   * Shorter label for the bottom bar, where a tab is a ~4rem column under an
   * icon rather than a full-width row.
   *
   * Only set it where the real label is genuinely too long for that: the bar
   * already carries "Encounters" and "Soundboard" without trouble, so this is
   * not a licence to abbreviate everything. It exists because folding the bar's
   * hand-written tab list into this registry silently renamed one tab — the bar
   * had said "Items" for `/vault` and the registry says "Item Vault" — and the
   * shorter one was a deliberate choice worth keeping rather than a copy that
   * had drifted.
   */
  shortLabel?: string;
  /** If true, item is dimmed and non-navigable when no campaign is active */
  requiresCampaign?: boolean;
  /** If set, item is hidden when this built-in optional rule is disabled for the active campaign */
  ruleKey?: string;
  /** If set, item is hidden while the named feature's admin flag is "hidden" (see useSimulacrumConfig). */
  featureFlag?: "simulacrum";
  /**
   * If set, item is hidden in a campaign whose game system does not offer this
   * feature (#934: a Generic campaign hides every 5e surface). Untagged items
   * are neutral and show in every system.
   */
  feature?: GameFeature;
  /**
   * If true, item shows only while the AI table is open in the active campaign (`useTableAccess().open`: the
   * campaign's owner has been granted the table, the campaign has AI on, and the account is not a child's).
   */
  requiresTable?: boolean;
  /**
   * Hide below `md`. For tools that target letter/A4 output (Scriptorium, Card
   * Forge, The Mint, …) where the editing surface is impractical on a phone.
   *
   * Per item rather than per group, which is where it used to live. The Publish
   * group happened to be uniformly A4-bound until Gallery joined it — and
   * Gallery is a list of images, perfectly usable on a phone, so inheriting a
   * group-level flag would have hidden it from the devices most likely to want
   * it.
   */
  desktopOnly?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    /**
     * The campaign itself — the story you author and the things you reach for at
     * the table. Ordered by how often a DM actually opens them rather than by
     * when each was built, which is what the order used to be.
     *
     * Dashboard, Notes, Quests and Calendar lead because they are the session
     * loop: what happened, what is next, when. NPCs and Atlas follow as the two
     * things looked up mid-scene. Encounters and Soundboard sit with them
     * because they are live-play surfaces, not prep ones. Party is lower than
     * its importance suggests only because the Dashboard already shows it.
     * Factions, Pantheon, Workshop and Interlude are world-building you set up
     * once and revisit rarely. Sessions, the log of evenings played and what was
     * written about each, sits at the foot beside Settings: it is looked at
     * between sessions rather than during one. Settings is last everywhere, always.
     */
    label: "Campaign",
    items: [
      {
        label: "Dashboard",
        to: "/dashboard",
        icon: IconNavDashboard,
        description: "Campaign overview",
      },
      {
        label: "Notes",
        to: "/notes",
        singular: "note",
        icon: IconNavNotes,
        description: "Your notes",
        requiresCampaign: true,
      },
      {
        label: "Canon",
        beta: true,
        to: "/canon",
        icon: IconNavCanon,
        description: "Truths, lore and secrets",
        requiresCampaign: true,
      },
      {
        label: "Quests",
        to: "/quests",
        singular: "quest",
        icon: IconNavQuests,
        description: "Quest log & objectives",
        requiresCampaign: true,
      },
      {
        label: "Calendar",
        to: "/calendar",
        icon: IconNavCalendar,
        description: "Faerûn timeline",
        requiresCampaign: true,
      },
      {
        label: "NPCs",
        to: "/npcs",
        singular: "NPC",
        icon: IconNavNpcs,
        description: "Non-player characters",
        requiresCampaign: true,
      },
      {
        label: "Atlas",
        to: "/locations",
        aliases: ["locations", "places"],
        singular: "location",
        icon: IconNavAtlas,
        description: "Realms, cities & dungeons",
        requiresCampaign: true,
      },
      {
        label: "Encounters",
        to: "/encounters",
        singular: "encounter",
        feature: "encounters",
        icon: IconNavEncounters,
        description: "Build & run combat",
        requiresCampaign: true,
      },
      {
        label: "Soundboard",
        to: "/soundboard",
        icon: IconNavSoundboard,
        description: "Ambient sounds & music",
        requiresCampaign: true,
      },
      {
        label: "Table",
        beta: true,
        to: "/table",
        feature: "party",
        requiresTable: true,
        icon: IconNavTable,
        description: "Play with an AI Narrator",
        requiresCampaign: true,
      },
      {
        label: "Party",
        to: "/party",
        singular: "hero",
        feature: "party",
        icon: IconNavParty,
        description: "Track heroes & initiative",
        requiresCampaign: true,
      },
      {
        label: "Factions",
        to: "/factions",
        singular: "faction",
        icon: IconNavFactions,
        description: "Guilds, cults & powers",
        requiresCampaign: true,
      },
      {
        label: "Pantheon",
        to: "/deities",
        aliases: ["deities", "gods"],
        singular: "deity",
        icon: IconNavPantheon,
        description: "Gods, deities & divine lore",
        requiresCampaign: true,
      },
      {
        label: "Web",
        to: "/web",
        aliases: ["relationships"],
        icon: IconNetwork,
        description: "Who is tied to what",
        requiresCampaign: true,
      },
      {
        label: "Workshop",
        to: "/crafting",
        aliases: ["crafting", "recipes"],
        singular: "recipe",
        icon: IconNavWorkshop,
        description: "Recipes & player crafting",
        requiresCampaign: true,
        ruleKey: "crafting",
      },
      {
        label: "Interlude",
        to: "/downtime",
        aliases: ["downtime"],
        icon: IconNavInterlude,
        description: "Downtime draws & outcomes",
        requiresCampaign: true,
        ruleKey: "downtime",
      },
      {
        label: "Sessions",
        to: "/sessions",
        icon: IconNavSessions,
        description: "Every evening at the table, and its notes",
        requiresCampaign: true,
      },
      {
        label: "Settings",
        to: "/campaign/settings",
        icon: IconNavSettings,
        description: "Campaign configuration",
        requiresCampaign: true,
      },
    ],
  },
  {
    /**
     * The 5e content a campaign draws on — statblocks, spells, items, species,
     * rules. Was called "Assets", next to a one-item "Reference" group holding
     * Reliquary alone.
     *
     * Both names had stopped describing the split. "Assets" implied a global
     * library standing apart from the campaign, and that stopped being true when
     * Bestiary, Spellbook and Item Vault gained per-campaign source gating
     * (`campaign_enabled_sources`) and `campaign_id` scoping: switching campaign
     * changes what is in them, exactly as it does for Notes. And a group label
     * over a single row is chrome that says nothing, so Reliquary — rules
     * content by any reading — joins the rest of the rules content.
     *
     * What actually separates this group from Campaign is not scope but kind:
     * above is the story you write, here is the material you write it from.
     *
     * These stay ungated (`requiresCampaign` unset) while every Campaign entry
     * is gated, and that is a preference rather than an oversight: the group is
     * a mix — Bestiary, Spellbook and Item Vault narrow to the active campaign,
     * while Hall of Heroes and most of the Codex do not — so there is no single
     * honest answer, and letting a DM browse content without first picking a
     * campaign is the friendlier one.
     */
    label: "Compendium",
    items: [
      {
        label: "Reliquary",
        to: "/rules",
        aliases: ["rules", "DM screen"],
        singular: "rule",
        feature: "reliquary",
        icon: IconNavReliquary,
        description: "DM screen, rules & custom systems",
      },
      {
        label: "Bestiary",
        to: "/monsters",
        aliases: ["monsters", "creatures", "stat blocks"],
        singular: "monster",
        feature: "bestiary",
        icon: IconNavBestiary,
        description: "Monster builder & compendium",
      },
      {
        label: "Spellbook",
        to: "/spells",
        aliases: ["spells"],
        singular: "spell",
        feature: "spellbook",
        icon: IconNavSpellbook,
        description: "Custom spell compendium",
      },
      {
        label: "Item Vault",
        shortLabel: "Items",
        to: "/vault",
        aliases: ["items", "magic items", "equipment"],
        singular: "item",
        feature: "item-vault",
        icon: IconNavItemVault,
        description: "Equipment & magic items",
      },
      {
        label: "Character Codex",
        to: "/codex",
        aliases: ["species", "classes", "backgrounds", "feats"],
        feature: "character-codex",
        icon: IconNavCodex,
        description:
          "Species, backgrounds, classes & archetypes for your players",
      },
      {
        label: "Dungeon Craft",
        to: "/dungeon-craft",
        aliases: ["traps", "puzzles", "roll tables"],
        icon: IconNavDungeonCraft,
        description: "Secret doors, traps, hazards & dungeon enigmas",
      },
      {
        label: "Hall of Heroes",
        to: "/hall-of-heroes",
        icon: IconNavHeroes,
        description: "Iconic characters importable into any campaign",
      },
    ],
  },
  {
    /**
     * Tools that turn a campaign into something outside the app — a PDF, a
     * printed card, a token, a mini, an image.
     *
     * Gallery moved here from "Assets": every image you have generated is the
     * output of these tools, not 5e content you build a campaign from.
     */
    label: "Publish",
    items: [
      {
        label: "Gallery",
        to: "/gallery",
        aliases: ["images", "art"],
        icon: IconNavGallery,
        description: "Every image you've generated, in one place",
        requiresCampaign: true,
      },
      {
        label: "Scriptorium",
        to: "/scriptorium",
        aliases: ["documents", "handouts", "PDF"],
        singular: "document",
        icon: IconNavScriptorium,
        description: "Craft & export documents",
      },
      {
        // No Illuminator glyph is drawn yet, so the lucide brush stands in until one is.
        label: "Illuminator",
        to: "/illuminator",
        aliases: ["image editor", "photo editor"],
        icon: IconBrush,
        description: "Edit pictures: crop, edges, grade, paint",
        desktopOnly: true,
      },
      {
        label: "Character Sheet",
        desktopOnly: true,
        to: "/character-sheet",
        feature: "party",
        icon: IconNavCharacterSheet,
        description: "Export printable character sheets (select a party member)",
      },
      {
        label: "Card Forge",
        desktopOnly: true,
        to: "/forge",
        icon: IconNavCardForge,
        description: "Print NPC, monster, item and spell cards, and loot decks",
      },
      {
        label: "The Mint",
        desktopOnly: true,
        to: "/tokens",
        aliases: ["tokens"],
        icon: IconNavMint,
        description: "Create VTT tokens & coins",
      },
      {
        label: "Simulacrum",
        beta: true,
        desktopOnly: true,
        to: "/minis",
        aliases: ["minis", "miniatures"],
        icon: IconNavSimulacrum,
        description: "Forge 3D minis from portraits",
        requiresCampaign: true,
        featureFlag: "simulacrum",
      },
      {
        label: "Book Nook",
        beta: true,
        desktopOnly: true,
        to: "/book-nook",
        aliases: ["moving pictures"],
        icon: IconNavBookNook,
        description: "Pictures that breathe, for your places",
        requiresCampaign: true,
      },
      {
        label: "Cartographer",
        desktopOnly: true,
        to: "/cartographer",
        aliases: ["map editor"],
        singular: "map",
        icon: IconNavCartographer,
        description: "Paint battle maps & dungeon layouts",
      },
    ],
  },
];
// Flat list kept for any consumers that still need it
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/** Which half of a session the DM is in. Mirrors `useAppUiStore().dmMode`. */
export type DmMode = "prep" | "play";

/**
 * What the bottom bar puts in reach by default, most important first — one pool
 * per mode, because the two halves of a session want different things: prep is
 * building the world, play is running it. A DM can reorder it and pin any other
 * visible page (`useDmBarPrefs`).
 *
 * Routes only. The bar used to carry its own `{ to, label, icon }` literals, a
 * second copy of ten entries that could disagree with the registry about an
 * icon or a label and never about anything loud enough to notice. Naming just
 * the route and resolving the rest through `sessionTabs()` leaves one
 * description of each destination.
 *
 * This deliberately mixes the sidebar's groups: at the table nobody is thinking
 * "is a monster campaign content or compendium content", they are thinking "I
 * need the statblock". Grouping is a browsing aid and belongs to the sidebar;
 * this is a reaching aid and is ranked purely by frequency.
 *
 * Rule-gated sections (Workshop, Interlude) are not defaults, since most
 * campaigns have them off. They can be pinned, and leave the bar while the rule
 * is off.
 */
export const SESSION_TAB_ROUTES: Record<DmMode, readonly string[]> = {
  prep: [
    "/npcs",
    "/locations",
    "/vault",
    "/quests",
    "/encounters",
    "/factions",
    "/deities",
    "/monsters",
    "/spells",
    "/notes",
  ],
  play: [
    "/dashboard",
    "/party",
    "/encounters",
    "/npcs",
    "/quests",
    "/notes",
    "/soundboard",
    "/locations",
    "/calendar",
    "/vault",
  ],
};

const NAV_BY_ROUTE = new Map(NAV_ITEMS.map((item) => [item.to, item]));

/**
 * The bar's tabs for a mode, resolved against the registry so label and icon
 * come from the same place the sidebar reads them.
 *
 * A route in `SESSION_TAB_ROUTES` with no registry entry is dropped rather than
 * rendered blank — that only happens if an item is removed from `NAV_GROUPS`
 * without being removed here, and a silently shorter bar is a better failure
 * than a tab with no icon and no name.
 */
export function sessionTabs(mode: DmMode, offers: FeatureOffers, tableOpen: boolean): NavItem[] {
  return SESSION_TAB_ROUTES[mode]
    .map((to) => NAV_BY_ROUTE.get(to))
    .filter((item): item is NavItem => item !== undefined && !navItemHiddenByFlag(item, false, offers, tableOpen));
}

/** Whether the active campaign's game system offers a feature (`useGameSystem().offers`). */
export type FeatureOffers = (feature: GameFeature) => boolean;

/**
 * The one place the featureFlag and game-system → visibility rules live. Every
 * nav consumer (sidebar, mobile sheet, the session bar via `sessionTabs`) calls
 * this instead of hand-writing the predicate; adding a gate means extending THIS
 * function only. `offers` is required so no consumer can forget the system.
 */
export function navItemHiddenByFlag(
  item: NavItem,
  simulacrumHidden: boolean,
  offers: FeatureOffers,
  tableOpen: boolean,
): boolean {
  if (item.featureFlag === "simulacrum" && simulacrumHidden) return true;
  if (item.requiresTable === true && !tableOpen) return true;
  return item.feature !== undefined && !offers(item.feature);
}

/** The DM Manual open on one page: `ManualHelpLink` and every "How … works" menu entry go through here. */
export function manualPageRoute(page: string) {
  return { path: "/rules", query: { tab: "manual", page } };
}
