// ── Table questions (#1212) ─────────────────────────────────────────────────
//
// A DM sends a roll table to the table as a question: each player picks their
// own, the table votes, or a player rolls. The question carries a snapshot of
// the table's entries (`options`), because players never read `roll_tables`
// (DM-only, and its entries carry DM notes). Schema and the reasons behind it:
// migration 20261116200111_table_questions.sql.

import type { Tables, TablesInsert } from "./database.generated.ts";

export const TABLE_QUESTION_MODES = ["pick", "vote", "roll"] as const;
/** pick: each chooses for their own character. vote: the table votes. roll: each rolls. */
export type TableQuestionMode = (typeof TABLE_QUESTION_MODES)[number];

/** What a roll table entry may name, so it can show that thing's picture. */
export const ENTRY_REF_KINDS = ["monster", "item", "npc"] as const;
export type EntryRefKind = (typeof ENTRY_REF_KINDS)[number];

/**
 * A roll table entry's link to a creature, item or NPC. Monster and item ids
 * are either a campaign row's uuid or a library text id (the #597 split, as
 * `useMonstersByIds` / `useItemsByIds` resolve them); an NPC id is a uuid.
 */
export type EntryRef = {
  kind: EntryRefKind;
  id: string;
};

/** One option of a sent question: a snapshot of a roll table entry, read by players. */
export type TableQuestionOption = {
  /** The roll table entry's id. */
  id: string;
  label: string;
  /** One or two plain sentences under the picture; the entry's player-facing blurb. */
  blurb: string | null;
  image_url: string | null;
  focal: { x: number; y: number } | null;
  /**
   * What the option is, when it names a creature, item or NPC: a gift grants it.
   * An NPC's ref is copied only into a gift, where the NPC joins the party; in any
   * other question a player has no use for its id, and a disguised one's would
   * say more than its picture does.
   */
  ref: EntryRef | null;
  /** The entry's range, read by a roll question. */
  min: number;
  max: number;
};

/** Any die from 1d1 to 1d9999: a weighted table's question rolls on its total weight (#1449). */
export type QuestionDie = `1d${number}`;

/**
 * A `table_questions` row.
 *
 * Column notes:
 * - `exclusive`: A pick: only one of each option at this table.
 * - `hidden`: A vote: the players do not see each other's votes until it closes.
 * - `gift`: A pick: what each player picks is theirs, granted by the database with the answer. Final.
 * - `outcome_option_id`: A closed vote's result: the DM's call.
 */
export type TableQuestion = Omit<Tables<"table_questions">, "mode" | "dice" | "options"> & {
  mode: TableQuestionMode;
  /** Set for a roll question only. */
  dice: QuestionDie | null;
  options: TableQuestionOption[];
};

export type TableQuestionInsert = Omit<
  TablesInsert<"table_questions">,
  "id" | "user_id" | "created_at" | "updated_at" | "closed_at" | "outcome_option_id" | "mode" | "dice" | "options"
> & {
  mode: TableQuestionMode;
  dice: QuestionDie | null;
  options: TableQuestionOption[];
};

/**
 * A `table_question_answers` row.
 *
 * Column notes:
 * - `option_id`: Null only for a roll that landed in a gap of the table.
 * - `rolled`: The die the server rolled; null for a pick or a vote.
 * - `companion_id`: What a gift gave: the companion a creature or NPC became. Written by the database only.
 * - `inventory_item_id`: What a gift gave: the item put in the pack. Written by the database only.
 */
export type TableQuestionAnswer = Tables<"table_question_answers">;
