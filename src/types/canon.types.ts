import type { AiProvenance } from "../../supabase/functions/_shared/provenance/types.ts";
import type { Tables } from "./database.generated.ts";
/**
 * The campaign's canon (#1226): one table, `canon_entries`, holding the
 * premise, the truths, the forces, the secrets, the open questions, the lore
 * and the backstories. The union literals mirror the migration's check
 * constraints; the MCP registry holds its enums equal to these.
 */
export const CANON_PARTS = [
  "premise",
  "truth",
  "force",
  "secret",
  "question",
  "lore",
  "backstory",
] as const;
export type CanonPart = (typeof CANON_PARTS)[number];

/**
 * The parts a client may create an entry in directly. A backstory is opened for a character (`open_backstory`) and
 * needs its `party_member_id`, so a plain create cannot make one. The MCP registry holds its create enum equal to this.
 */
export const CANON_CREATE_PARTS = ["premise", "truth", "force", "secret", "question", "lore"] as const;

/** Set only when `part` is `premise`. */
export const PREMISE_KINDS = ["pitch", "theme", "table", "voice", "look", "line", "veil"] as const;
export type PremiseKind = (typeof PREMISE_KINDS)[number];

/** Set only when `part` is `truth`. */
export const KNOWLEDGE_MARKS = ["all", "some", "secret"] as const;

/** What a piece of lore is (`canon_entries.lore_kind`, the database's check). */
export const LORE_KINDS = ["history", "legend", "culture", "magic", "place", "faith", "other"] as const;
export type LoreKind = (typeof LORE_KINDS)[number];
export type KnowledgeMark = (typeof KNOWLEDGE_MARKS)[number];

/** How an entry ended (`canon_entries.closed_as`): a question is answered; a force succeeded, was stopped or faded. */
export const CANON_CLOSED_AS = ["answered", "succeeded", "stopped", "faded"] as const;
export type CanonClosedAs = (typeof CANON_CLOSED_AS)[number];

/**
 * A `canon_entries` row. The text columns under check constraints (`part`, `premise_kind`, `knowledge`, `lore_kind`,
 * `closed_as`) are narrowed to their unions here. What the columns mean beyond their type:
 * - `body` is a Tiptap JSON string.
 * - `audience` is who reads it: nobody, the party or the named characters (#1292 6d). A secret's audience counts only
 *   once it is revealed (`revealed_at`); a backstory is always its own character's besides.
 * - `revealed_at` is when a secret was revealed, or a truth told to the party (#1279 item 27). Set only on a secret
 *   or a truth: until then players never read a secret, and a told truth's moment is what gives it a New dot and a
 *   place in a session. `revealed_session_id` is the session running then; only ever set with `revealed_at` (#1258).
 * - `cover_story` is what people wrongly believe in a secret's place (#1279 item 15); set only on a secret, and
 *   players read it, alone, until the reveal.
 * - `loose_end_left_at` is when the DM said "Leave it" to this entry as a loose end (#1279 item 21); Tonight and the
 *   read-through skip it.
 * - `if_succeeds`, `wants` and `clock_size` (2 to 12 ticks; null is no clock) are set only when `part` is `force`.
 * - `reference_images` is up to four style reference pictures, on the Look premise entry only (#1252).
 * - `world_*` is when it happened in the world, in the campaign's calendar; a month needs a year and a day a month.
 * - `party_member_id` is set only when `part` is `backstory`: the character whose past this is (one per character).
 * - `closed_as`, `closed_at` and `closed_note` say how the entry ended; set together, only on a question or a force.
 * - `became_entry_id` is the entry this one turned into (the truth or secret that answers a question, the truth a
 *   revealed secret became).
 * - `from_fact_id` is the table fact (`story_facts`) this truth was made from; set only when `part` is `truth`; one
 *   fact makes at most one truth.
 * - `arc_id` is the arc (`canon_arcs`) it belongs to; never set on a premise entry.
 * - `habitat_id` (`campaign_habitats`, the Ecology part) and `species_id` (`campaign_species`, the field guide) are
 *   set only when `part` is `truth`.
 * - `if_succeeds`: What happens if nobody stops a force (#1258). Set only when `part` is `force`.
 * - `wants`: What a force wants, in one line. Set only when `part` is `force`.
 * - `clock_size`: How many ticks fill a force's clock (2 to 12); null is no clock. Set only when `part` is `force`.
 * - `arc_id`: The arc this entry belongs to (`canon_arcs`); never set on a premise entry.
 * - `habitat_id`: The habitat this truth belongs to (`campaign_habitats`, the Ecology part); set only when `part` is
 *   `truth`.
 * - `species_id`: The species this truth belongs to (`campaign_species`, the field guide); set only when `part` is
 *   `truth`.
 */
export type CanonEntry = Omit<
  Tables<"canon_entries">,
  "part" | "premise_kind" | "knowledge" | "lore_kind" | "closed_as" | "ai_provenance"
> & {
  part: CanonPart;
  premise_kind: PremiseKind | null;
  knowledge: KnowledgeMark | null;
  lore_kind: LoreKind | null;
  closed_as: CanonClosedAs | null;
  ai_provenance: AiProvenance | null;
};

/**
 * One passage of a lore entry, in order (`sort_order`). The first is told with the entry itself; every later one is
 * told on its own (`told_at`, to the audience below) and may say where it comes out: a place, a
 * person or a beat, at most one of the three. `audience` is who it is told to (#1292 6d). `told_session_id` is the
 * session running when it was told; only ever set with `told_at`. `author_id` is who wrote it: the DM, or (in a
 * backstory) the character's player; null once that account is gone. `dm_edited_at` is when the DM last rewrote a
 * player's passage (#1279 item 30), cleared by the player's own next edit; `body_before_dm_edit` is what the player
 * had written before the DM's first edit since, null when the DM has not edited it.
 */
export type CanonLorePassage = Omit<Tables<"canon_lore_passages">, "ai_provenance"> & {
  ai_provenance: AiProvenance | null;
};

/**
 * One clue to a secret: a line placed at a place, a person or a quest beat (at most one of the three, or none yet).
 * `found_at` is when the party found it at the table; `found_session_id` is the session that was running then.
 * `item_id` is an item the clue lies in (a letter, a locket) and `document_id` a Scriptorium handout (#1258); one
 * place at most, as above. `passage_id` is the lore passage this clue is, when it points at one: telling the passage
 * finds the clue (in the database).
 */
export type CanonClue = Omit<Tables<"canon_clues">, "ai_provenance"> & { ai_provenance: AiProvenance | null };

/**
 * One step of what a force does next, in order (`sort_order`). `reached_at` is when the world got there;
 * `reached_session_id` is the session running then, only ever set with `reached_at`. `due_*` is when the step is due
 * in the world's calendar: a year, a year and month, or a whole date (#1258). `calendar_event_id` is the Calendar
 * event the DM put this step on (#1279 item 32); null until then, and again if that event is deleted.
 */
export type CanonForceStep = Omit<Tables<"canon_force_steps">, "ai_provenance"> & { ai_provenance: AiProvenance | null };

/**
 * One move of a force's clock: forward is positive, back is negative. The clock's fill is the sum of these, never
 * stored. Written and deleted, never updated. `delta` is non-zero, -12 to 12; `step_id` is the step this tick reached,
 * when it is the tick a Reached tick wrote (null for a tick by hand); `world_*` is the world's date when it ticked,
 * from the campaign's calendar, when the campaign keeps one.
 */
export type CanonForceTick = Tables<"canon_force_ticks">;

/** The parts of the canon that may be tied to a quest; the database refuses a premise entry or an open question (23514). */
export const QUEST_LINKED_PARTS = ["force", "secret", "truth", "lore", "backstory"] as const;
export type QuestLinkedPart = (typeof QUEST_LINKED_PARTS)[number];

/** A quest a canon entry matters in: where the party meets a force, the quest that uncovers a secret. Unique per (entry, quest). Written and deleted. */
export type CanonEntryQuest = Tables<"canon_entry_quests">;

/** A player's question about the world (#1258 item 24). The DM adopts it as an open question or lets it be. */
export type CanonWonder = Tables<"canon_wonders">;

/** A line or veil a player asked for privately (#1279 item 29). `asked_by` is set only when the player signed it. */
export type CanonLineRequest = Omit<Tables<"canon_line_requests">, "kind"> & { kind: "line" | "veil" };

/** One thing the DM pinned for the next session (#1279 item 20): exactly one of the four ids is set. */
export type CanonTonightPin = Tables<"canon_tonight_pins">;
