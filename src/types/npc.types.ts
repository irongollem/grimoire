import type { AiProvenance } from "../ai/provenance.ts";
import type { MonsterSize, MonsterStatBlock } from "./monster.types.ts";
import type { Audience } from "./audience.types.ts";

export type NpcStatus = "alive" | "dead" | "missing" | "unknown";
export type NpcRelationship =
  | "hostile"
  | "unfriendly"
  | "indifferent"
  | "friendly"
  | "helpful"
  | "unknown";

export const NPC_RELATIONSHIP_LABELS: Record<NpcRelationship, string> = {
  hostile:      "Hostile",
  unfriendly:   "Unfriendly",
  indifferent:  "Indifferent",
  friendly:     "Friendly",
  helpful:      "Helpful",
  unknown:      "Unknown",
};

export interface SpellcastingEntry {
  frequency: string; // e.g. "at will", "3/day each", "1st level (4 slots)"
  spell_ids: string[];
}

export type SpellcastingAbility = "INT" | "WIS" | "CHA";

export interface SpellcastingBlock {
  ability?: SpellcastingAbility;
  save_dc?: number;
  attack_bonus?: number;
  entries: SpellcastingEntry[];
}

/**
 * An NPC's combat stat block. The same shape as a monster's: one type, so the
 * runner, the editor and the structured-action parser (#1017) never have to
 * know which table a block came from.
 */
export type StatBlock = MonsterStatBlock;

export interface Npc {
  id: string;
  user_id: string;
  campaign_id: string | null;
  name: string;
  race: string | null;
  alignment: string | null;
  age: string | null;
  /** Birth date on the campaign's calendar (#1086); the year alone gives an age. */
  born_year: number | null;
  born_month: number | null;
  born_day: number | null;
  /** Death date, DM-only like the birth date; `status` still says who is dead. */
  died_year: number | null;
  died_month: number | null;
  died_day: number | null;
  occupation: string | null;
  location_id: string | null;
  appearance: string | null;
  personality: string | null;
  /** How this character talks (#1021): register, pace, turns of phrase, a sample line. Plain text, DM-only. */
  voice: string | null;
  /** The voice slot that reads this character aloud at the AI table (#1272, `speech_voices`); null until picked or cast. DM-only. */
  speech_voice_id: string | null;
  backstory: string | null;
  notes: string | null;
  status: NpcStatus;
  relationship: NpcRelationship;
  portrait_url: string | null; // tall profile image
  portrait_focal_point?: { x: number; y: number } | null; // manual override for FocalImage (0–100 percentages)
  // The true form on a transparent background, preferred in Scriptorium books
  // and on tokens (#917). Never shown to players while the NPC is concealed.
  cutout_url: string | null;
  /** The NPC's creature size: sets its token's footprint on the battle map (#1125). */
  size: MonsterSize;
  // Alter ego / disguise: false identity shown to players until revealed
  disguise_name: string | null;
  disguise_portrait_url: string | null;
  disguise_portrait_focal_point?: { x: number; y: number } | null;
  is_revealed: boolean;
  tags: string[];
  stat_block: StatBlock | null;
  linked_monster_id: string | null; // links to a Bestiary monster (monstrous NPC)
  scriptorium_doc_id: string | null; // links to a ScriptoriumDocument (e.g. stat block sheet)
  /** Who the NPC is shown to: nobody, the party or the named characters (#1292 6b). Players read it with `audience_members` empty. */
  audience: Audience;
  audience_members: string[];
  player_visible_fields: string[]; // subset of: portrait | name | status | race | occupation | relationship | location
  ai_provenance?: AiProvenance | null;
  /** When the disguise fell (set by a DB trigger only); null while concealed or never disguised. */
  unmasked_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * What the campaign NPC list carries (#999). The five prose columns are the bulk
 * of an NPC row (`npcs` holds most of its size in TOAST) and a list only draws
 * names, portraits and badges, so `useNpcs` leaves them out and a screen that
 * needs them reads the one record (`useNpc`). `stat_block` stays: the encounter
 * builder, its difficulty maths, the runner and the card/companion forms resolve
 * a stat block for every NPC they list, and doing that with a fetch per row
 * would trade one wide read for many narrow ones.
 */
export const NPC_LIST_HEAVY_COLUMNS = ["appearance", "personality", "voice", "backstory", "notes"] as const;
export type NpcListRow = Omit<Npc, (typeof NPC_LIST_HEAVY_COLUMNS)[number]>;

/** Every `npcs` column except the heavy ones; a typed list so a renamed column fails the build. */
export const NPC_LIST_COLUMNS = [
  "id", "user_id", "campaign_id", "name", "race", "alignment", "age", "born_year", "born_month", "born_day", "died_year", "died_month", "died_day", "occupation", "location_id",
  "status", "relationship", "portrait_url", "portrait_focal_point", "cutout_url", "size", "stat_block", "disguise_name",
  "disguise_portrait_url", "disguise_portrait_focal_point", "is_revealed", "tags", "linked_monster_id",
  "scriptorium_doc_id", "audience", "audience_members", "player_visible_fields", "ai_provenance", "unmasked_at", "speech_voice_id",
  "created_at", "updated_at",
] as const satisfies readonly (keyof NpcListRow)[];

/**
 * NPC as returned by the `get_player_visible_npcs` projection. Field-gated, so a
 * hidden `name` (and other gated columns) can be null — use this, not `Npc`, for
 * anything reading `useSharedNpcs`, and resolve the name through `getNpcDisplayName`
 * (falling back to "???"). Also carries `relevance` (1–5), which the RPC returns.
 */
export type PlayerNpc = Omit<Npc, "name" | "size"> & {
  name: string | null;
  relevance?: number;
  /** First moment this viewer could see the NPC (`reveals`); null when unknown. */
  revealed_at?: string | null;
  /** The session of the viewer's earliest reveal of this NPC (null: outside the log). */
  revealed_session_id?: string | null;
};

export type NpcInsert = Omit<
  Npc,
  "id" | "user_id" | "created_at" | "updated_at" | "unmasked_at" | "location_id" | "linked_monster_id" | "size"
  | "born_year" | "born_month" | "born_day" | "died_year" | "died_month" | "died_day" | "speech_voice_id"
> & {
  location_id?: string | null;
  /** A new character has no voice until the DM picks one or the table casts one (#1272). */
  speech_voice_id?: string | null;
  linked_monster_id?: string | null;
  /** Omit to take the column default: Medium. */
  size?: MonsterSize;
  /** Omit to take the column default of null: no birth date. */
  born_year?: number | null;
  born_month?: number | null;
  born_day?: number | null;
  /** Omit to take the column default of null: no death date. */
  died_year?: number | null;
  died_month?: number | null;
  died_day?: number | null;
};
export type NpcUpdate = Partial<NpcInsert>;

// ── Hall of Heroes ─────────────────────────────────────────────────────────────

export interface HallOfHero {
  id: string;
  user_id: string;
  name: string;
  setting: string;
  race: string | null;
  alignment: string | null;
  age: string | null;
  occupation: string | null;
  appearance: string | null;
  personality: string | null;
  backstory: string | null;
  status: NpcStatus;
  relationship: NpcRelationship;
  portrait_url: string | null;
  card_art_url: string | null;
  portrait_focal_point?: { x: number; y: number } | null;
  disguise_name: string | null;
  disguise_portrait_url: string | null;
  disguise_portrait_focal_point?: { x: number; y: number } | null;
  is_revealed: boolean;
  tags: string[];
  stat_block: StatBlock | null;
  created_at: string;
  updated_at: string;
}

export type HallOfHeroInsert = Omit<HallOfHero, "id" | "user_id" | "created_at" | "updated_at">;
export type HallOfHeroUpdate = Partial<HallOfHeroInsert>;

// ── NPC sets ("playlists") ────────────────────────────────────────────────────
// A named, ordered collection of NPCs a DM keeps together for a session and can
// export to the Card Forge. `npc_ids` is ordered; ids of deleted NPCs are
// tolerated and filtered out at render time.

export interface NpcSet {
  id: string;
  user_id: string;
  campaign_id: string;
  name: string;
  description: string | null;
  npc_ids: string[];
  created_at: string;
  updated_at: string;
}

export type NpcSetInsert = Omit<
  NpcSet,
  "id" | "user_id" | "campaign_id" | "created_at" | "updated_at"
>;
export type NpcSetUpdate = Partial<NpcSetInsert>;
