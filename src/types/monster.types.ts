import type { Audience } from "./audience.types.ts";
import type { SpellcastingBlock } from "./npc.types.ts";
import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { Defenses, StatBlockEntry } from "./statBlock.types.ts";

export const MONSTER_TYPES = [
  "aberration",
  "beast",
  "celestial",
  "construct",
  "dragon",
  "elemental",
  "fey",
  "fiend",
  "giant",
  "humanoid",
  "monstrosity",
  "ooze",
  "plant",
  "undead",
] as const;

export type MonsterType = (typeof MONSTER_TYPES)[number];

export const MONSTER_SIZES = [
  "tiny",
  "small",
  "medium",
  "large",
  "huge",
  "gargantuan",
] as const;

export type MonsterSize = (typeof MONSTER_SIZES)[number];

/**
 * How a creature plays its turn when the app's AI runs it (#1203). APP CONVENTION: the books do not say how a monster
 * thinks. Every field is optional, and a filled field wins over the one `tacticalProfile` derives from the stat block.
 * Carried inside the stat block (the database's stat-block guard passes unknown keys through), so it needs no column.
 */
export interface MonsterTactics {
  role?: "brute" | "skirmisher" | "artillery" | "controller" | "leader" | "lurker";
  targets?: "nearest" | "most_wounded" | "spellcasters_first" | "lowest_armor";
  /** `breaksAt` is a share of maximum hit points, 0 to 1; 0 means it never breaks. */
  morale?: { breaksAt: number; then: "flee" | "surrender" | "fight_on" };
  cover?: "ignores" | "when_cheap" | "fights_from";
  /** The DM's own line about how it fights. Carried through, never interpreted. */
  note?: string;
}

export interface MonsterStatBlock {
  armor_class: number;
  hit_points: string; // pure dice expr, e.g. "8d8+16"
  speed: string; // e.g. "30 ft."
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
  challenge_rating: string; // e.g. "5" | "1/2" | "1/4"
  proficiency_bonus?: number; // e.g. 3 (overrides CR-derived default)
  // 2024 stat blocks print a flat "Initiative +N" derived from DEX + proficiency
  // (and sometimes more). Absent/null means "derive from DEX mod" (2014 behavior).
  initiative_bonus?: number | null;
  saving_throws?: string; // e.g. "Con +5, Wis +3"
  skills?: Record<string, string>; // e.g. { perception: '+3', stealth: '+5' }
  /** Resistances, immunities, vulnerabilities and condition immunities, typed (#1017). */
  defenses: Defenses;
  senses?: string;
  languages?: string;
  special_abilities?: StatBlockEntry[];
  actions?: StatBlockEntry[];
  bonus_actions?: StatBlockEntry[];
  reactions?: StatBlockEntry[];
  legendary_resistance?: number;
  legendary_actions?: StatBlockEntry[];
  lair_actions?: StatBlockEntry[];
  spellcasting?: SpellcastingBlock;
  /** How the AI plays this creature (#1203); absent means everything is derived from the numbers above. */
  tactics?: MonsterTactics;
}

/**
 * One row of `browse_monsters` (#972): just what a bestiary card paints. The
 * three stat fields are the raw `stat_block` values the server lifts out, so
 * they are null when a block lacks one. Never seed a `Monster` cache with this
 * (`useResolvedMonster` reads full rows from those keys).
 */
export interface MonsterBrowseRow {
  id: string;
  name: string;
  size: MonsterSize;
  monster_type: MonsterType;
  habitat: string | null;
  source: string | null;
  source_title: string | null;
  is_shared: boolean;
  tags: string[];
  image_url: string | null;
  portrait_focal_point: { x: number; y: number } | null;
  challenge_rating: string | null;
  armor_class: number | null;
  hit_points: string | null;
}

export interface Monster extends VersionedContentMetadata {
  id: string;
  user_id: string;
  /** NULL = available in every campaign; set = only visible when that campaign
   *  is active. Shared library_monsters rows are always null — they are gated
   *  by the campaign's enabled sources instead. */
  campaign_id: string | null;
  name: string;
  monster_type: MonsterType;
  size: MonsterSize;
  alignment: string;
  habitat: string | null;
  /** Library rows only: what the creature is good for on the road (`library_monsters.travel`, #1222); read with
   *  `beastTravelOf`. A campaign's own monsters have none. */
  travel?: unknown;
  lair_location_id?: string | null; // user monsters only — SRD rows are shared content with no location FK
  source: string | null;       // Open5e document slug when imported, or free text
  source_title?: string | null; // Open5e document full title
  source_url?: string | null;   // Open5e document URL
  tags: string[];
  stat_block: MonsterStatBlock;
  description?: string | null;
  notes: string | null;
  image_url: string | null;    // portrait / profile image (tall)
  cutout_url: string | null;   // the creature alone on a transparent background — Scriptorium books prefer this over image_url (#917)
  portrait_focal_point?: { x: number; y: number } | null;
  ai_provenance?: AiProvenance | null;
  created_at: string;
  updated_at: string;
  is_shared?: boolean;            // true for read-only shared library_monsters rows, whatever the publisher
  open5e_import?: boolean;     // true when the row was upserted by Open5e sync
}

/**
 * What a *player* receives, which is not a `Monster` (#842).
 *
 * `get_player_visible_monsters` returns `stat_block` as **null** whenever the
 * DM has not revealed a creature's stats — the gate is `reveal_stats`, and
 * withholding is the whole point of that column. `monsters.stat_block` is NOT
 * NULL, so `Monster` is accurate for a row and wrong for a projection.
 *
 * That mismatch is not academic: three users hit `null is not an object
 * (evaluating 'monster.stat_block.challenge_rating')` in production, and
 * nothing could fail to compile because the type promised a stat block was
 * always there.
 *
 * So player surfaces take this type instead, and the compiler tells their
 * authors what a DM-surface author never has to think about. The alternative —
 * optional-chaining `stat_block` at all ~30 call sites — would silence the
 * distinction rather than express it, and leave the next player surface to
 * rediscover it the same way.
 */
export type PlayerVisibleMonster = Omit<Monster, "stat_block"> & {
  stat_block: MonsterStatBlock | null;
};


export type MonsterInsert = Omit<Monster, "id" | "user_id" | "created_at" | "updated_at">;
export type MonsterUpdate = Partial<MonsterInsert>;

/** A monster as a picker or a name lookup needs it: no stat block, no
 *  description. Read through `useMonsterIndex`; it is not a `Monster`, and the
 *  compiler should say so to anything that reaches for `stat_block`. */
export interface MonsterIndexEntry {
  id: string;
  name: string;
  monster_type: MonsterType;
  size: MonsterSize;
  /** Lifted from `stat_block.challenge_rating`; null when a stat block carries none. */
  challenge_rating: string | null;
  /** Lifted from `stat_block.speed`, a string like "30 ft., fly 60 ft.". */
  speed: string | null;
  source: string | null;
  source_title: string | null;
  image_url: string | null;
  portrait_focal_point: Monster["portrait_focal_point"];
  /** Own rows only; a library row's cutout lives in the art tables. */
  cutout_url: string | null;
  is_shared: boolean;
  campaign_id: string | null;
  /** Author of an own row; null for a library row. With `campaign_id` null and
   *  another account's id, it is another DM's library (#590): readable, not editable. */
  user_id: string | null;
}

export interface DiscoveredMonster {
  id: string;
  campaign_id: string;
  monster_id: string | null;   // custom monster FK
  library_monster_id: string | null;     // SRD monster stable ID e.g. "srd_aboleth"
  /** Who the party's discovery is for: nobody, the party (a late joiner too), or `audience_members` (#1292 PR 6a). */
  audience: Audience;
  audience_members: string[];
  /**
   * Whether the party may see this creature's numbers. **False withholds the
   * challenge rating too** — `get_player_visible_monsters` nulls the whole
   * `stat_block`, and the CR lives inside it, so the bestiary shows "CR ???".
   *
   * An earlier revision of this comment said "false = name/art/CR only", which
   * the code has never done. The behaviour was right and the comment was wrong:
   * CR is a spoiler, decided 7 Sep 2026 (#842). Pinned by
   * `supabase/tests/monster_stat_reveal.test.sql`, so passing "just the CR"
   * through — which that comment invited — now fails rather than leaking.
   *
   * What players do get before the reveal is the name and the art: they met the
   * thing, they just have not measured it.
   */
  reveal_stats: boolean;
  discovered_at: string;
}

export type DiscoveredMonsterInsert = Omit<DiscoveredMonster, "id" | "discovered_at" | "reveal_stats"> & { reveal_stats?: boolean };
