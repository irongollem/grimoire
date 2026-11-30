import type { AiProvenance } from "../ai/provenance.ts";
import type { MonsterSize, MonsterStatBlock } from "./monster.types.ts";
import type { Enums, Tables, TablesInsert } from "./database.generated.ts";

export type NpcStatus = "alive" | "dead" | "missing" | "unknown";
export type NpcRelationship = Enums<"npc_relationship">;

export const NPC_RELATIONSHIP_LABELS: Record<NpcRelationship, string> = {
  hostile:      "Hostile",
  unfriendly:   "Unfriendly",
  indifferent:  "Indifferent",
  friendly:     "Friendly",
  helpful:      "Helpful",
  unknown:      "Unknown",
};

export type SpellcastingEntry = {
  frequency: string; // e.g. "at will", "3/day each", "1st level (4 slots)"
  spell_ids: string[];
};

export type SpellcastingAbility = "INT" | "WIS" | "CHA";

export type SpellcastingBlock = {
  ability?: SpellcastingAbility;
  save_dc?: number;
  attack_bonus?: number;
  entries: SpellcastingEntry[];
};

/**
 * An NPC's combat stat block. The same shape as a monster's: one type, so the
 * runner, the editor and the structured-action parser (#1017) never have to
 * know which table a block came from.
 */
export type StatBlock = MonsterStatBlock;

/**
 * An `npcs` row. What the columns mean beyond their type:
 * - `born_*` is the birth date on the campaign's calendar (#1086; the year alone gives an age); `died_*` the death
 *   date, DM-only like the birth date (`status` still says who is dead).
 * - `voice` is how this character talks (#1021): register, pace, turns of phrase, a sample line. Plain text, DM-only.
 * - `speech_voice_id` is the voice slot that reads this character aloud at the AI table (#1272, `speech_voices`);
 *   null until picked or cast. DM-only.
 * - `portrait_focal_point` is a manual override for FocalImage (0-100 percentages).
 * - `cutout_url` is the true form on a transparent background, preferred in Scriptorium books and on tokens (#917);
 *   never shown to players while the NPC is concealed.
 * - `size` is the creature size: it sets the token's footprint on the battle map (#1125).
 * - `disguise_*` is the alter ego, the false identity shown to players until revealed (`is_revealed`).
 * - `linked_monster_id` links to a Bestiary monster (monstrous NPC); `scriptorium_doc_id` to a ScriptoriumDocument
 *   (e.g. a stat block sheet).
 * - `audience` is who the NPC is shown to: nobody, the party or the named characters (#1292 6b). Players read it
 *   with `audience_members` empty.
 * - `player_visible_fields` is a subset of: portrait | name | status | race | occupation | relationship | location.
 * - `unmasked_at` is when the disguise fell (set by a DB trigger only); null while concealed or never disguised.
 * - `portrait_url`: tall profile image.
 * - `size`: The NPC's creature size: sets its token's footprint on the battle map (#1125).
 */
export type Npc = Omit<
  Tables<"npcs">,
  "status" | "size" | "stat_block" | "ai_provenance" | "portrait_focal_point" | "disguise_portrait_focal_point"
> & {
  status: NpcStatus;
  size: MonsterSize;
  stat_block: StatBlock | null;
  ai_provenance: AiProvenance | null;
  portrait_focal_point: { x: number; y: number } | null;
  disguise_portrait_focal_point: { x: number; y: number } | null;
};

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
export type NpcListRow = Omit<Npc, (typeof NPC_LIST_HEAVY_COLUMNS)[number] | "demo_source" | "relevance">;

/** Every `npcs` column except the heavy ones; a typed list so a renamed column fails the build. */
export const NPC_LIST_COLUMNS = [
  "id", "user_id", "campaign_id", "name", "race", "alignment", "age", "born_year", "born_month", "born_day", "died_year", "died_month", "died_day", "occupation", "location_id",
  "status", "relationship", "portrait_url", "portrait_focal_point", "cutout_url", "size", "stat_block", "disguise_name",
  "disguise_portrait_url", "disguise_portrait_focal_point", "is_revealed", "tags", "linked_monster_id",
  "scriptorium_doc_id", "audience", "audience_members", "player_visible_fields", "ai_provenance", "unmasked_at", "speech_voice_id",
  "created_at", "updated_at",
] as const satisfies readonly (keyof NpcListRow)[];

/** Fails the build when a column joins `npcs` (and so `NpcListRow`) without joining the list read, or the list read keeps a column it should not. */
type MissingFromList = Exclude<keyof NpcListRow, (typeof NPC_LIST_COLUMNS)[number]>;
export type NpcListColumnsAreComplete = [MissingFromList] extends [never] ? true : { missing: MissingFromList };

/**
 * NPC as returned by the `get_player_visible_npcs` projection. Field-gated, so a
 * hidden `name` (and other gated columns) can be null — use this, not `Npc`, for
 * anything reading `useSharedNpcs`, and resolve the name through `getNpcDisplayName`
 * (falling back to "???"). Also carries `relevance` (1–5), which the RPC returns.
 */
export type PlayerNpc = Omit<Npc, "name" | "size" | "relevance"> & {
  name: string | null;
  relevance?: number;
  /** First moment this viewer could see the NPC (`reveals`); null when unknown. */
  revealed_at?: string | null;
  /** The session of the viewer's earliest reveal of this NPC (null: outside the log). */
  revealed_session_id?: string | null;
};

/**
 * What the columns mean beyond their type:
 * - `speech_voice_id`: A new character has no voice until the DM picks one or the table casts one (#1272).
 */
export type NpcInsert = Omit<
  TablesInsert<"npcs">,
  | "id" | "user_id" | "created_at" | "updated_at" | "unmasked_at" | "demo_source"
  | "status" | "size" | "stat_block" | "ai_provenance" | "portrait_focal_point" | "disguise_portrait_focal_point"
> & {
  status?: NpcStatus;
  /** Omit to take the column default: Medium. */
  size?: MonsterSize;
  stat_block?: StatBlock | null;
  ai_provenance?: AiProvenance | null;
  portrait_focal_point?: { x: number; y: number } | null;
  disguise_portrait_focal_point?: { x: number; y: number } | null;
};
export type NpcUpdate = Partial<NpcInsert>;

/** The editor's working copy: every column the form binds is present, so it reads without undefined checks. */
export type NpcForm = Omit<NpcInsert, "notes" | "size"> & { size: MonsterSize } & Required<
    Pick<
      NpcInsert,
      | "status"
      | "relationship"
      | "tags"
      | "is_revealed"
      | "disguise_name"
      | "disguise_portrait_url"
      | "player_visible_fields"
      | "audience"
      | "audience_members"
      | "ai_provenance"
      | "campaign_id"
    >
  >;

// ── Hall of Heroes ─────────────────────────────────────────────────────────────

export type HallOfHero = Omit<
  Tables<"hall_of_heroes">,
  "status" | "stat_block" | "portrait_focal_point" | "disguise_portrait_focal_point"
> & {
  status: NpcStatus;
  stat_block: StatBlock | null;
  portrait_focal_point: { x: number; y: number } | null;
  disguise_portrait_focal_point: { x: number; y: number } | null;
};

export type HallOfHeroInsert = Omit<HallOfHero, "id" | "user_id" | "created_at" | "updated_at">;
export type HallOfHeroUpdate = Partial<HallOfHeroInsert>;

// ── NPC sets ("playlists") ────────────────────────────────────────────────────
// A named, ordered collection of NPCs a DM keeps together for a session and can
// export to the Card Forge. `npc_ids` is ordered; ids of deleted NPCs are
// tolerated and filtered out at render time.

export type NpcSet = Tables<"npc_sets">;

export type NpcSetInsert = Omit<
  NpcSet,
  "id" | "user_id" | "campaign_id" | "created_at" | "updated_at"
>;
export type NpcSetUpdate = Partial<NpcSetInsert>;
