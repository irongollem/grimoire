// ── Random encounter / wandering monster tables (issue #120) ─────────────────
//
// Each table has a die (1d4 ... 1d100) and a flat list of entries addressed by
// inclusive ranges, or no die and a weight per entry (#1449). Entries can either reference an Encounter
// from the bestiary (the canonical source) or fall back to a free-text label
// for results the DM hasn't built an Encounter entity for yet.
//
// Entries live in JSONB on `roll_tables.entries` rather than a separate
// table — most tables have 4–20 entries, JSONB keeps reordering/batch edits
// a single update, and we don't need to query into individual entries.

import type { AiProvenance } from "@/ai/provenance";
import type { EntryRef } from "@/types/tableQuestion.types";
import type { Tables, TablesInsert } from "./database.generated.ts";

export const ROLL_TABLE_DICE = ["1d4", "1d6", "1d8", "1d10", "1d12", "1d20", "1d100"] as const;
export type RollTableDie = (typeof ROLL_TABLE_DICE)[number];

/** Maximum face for each supported die — matches the right side of the dice string. */
export const ROLL_TABLE_DIE_MAX: Record<RollTableDie, number> = {
  "1d4":   4,
  "1d6":   6,
  "1d8":   8,
  "1d10":  10,
  "1d12":  12,
  "1d20":  20,
  "1d100": 100,
};

/** The two lists a name culture draws its parts from. */
export type NamePartSlot = "start" | "end";

export type RollTableEntry = {
  /** Stable client-side uuid for v-for keying + reorder safety. */
  id: string;
  /** Inclusive range start (1..die_max). */
  min: number;
  /** Inclusive range end (>= min, <= die_max). */
  max: number;
  /** This entry's share of a weighted table (>= 1); `min`/`max` are ignored there. */
  weight?: number;
  /** Rolling this rolls the same table twice more, leaving such entries out. */
  roll_twice?: boolean;
  /** Display label / free-text description. Required even when an
   *  encounter is linked — used as the headline shown when the result is
   *  rolled, the encounter's name is shown as a sub-line. A `{{table:<id>}}`
   *  token in it rolls that table (`lib/rollTables/refs.ts`). */
  label: string;
  /** Optional FK into `encounters` — we never JOIN on this server-side,
   *  the client resolves it via `useEncounters()` for display + navigation. */
  encounter_id?: string | null;
  /** Free-form DM note shown alongside the rolled entry. */
  notes?: string | null;
  /** The creature, item or NPC this entry is (#1212), so it shows that thing's picture. */
  ref?: EntryRef | null;
  /** One or two plain sentences a player reads under the picture when the table is
   *  sent as a question (#1212). Unlike `notes`, players see it. */
  blurb?: string | null;
  /** A name culture's part (`name_patterns` set on the table, #1449): which list it is drawn from. `label` is the part's text. */
  slot?: NamePartSlot;
  /** A name culture's part: what it means (`bird`, `late, kept`), shown under a name and edited like any entry. */
  concept?: string;
};

/** A roll table, as `roll_tables` holds it. */
export type RollTable = Omit<Tables<"roll_tables">, "dice" | "entries" | "ai_provenance" | "name_patterns"> & {
  /** Null on an ordinary table; a name culture lists the name shapes it builds (#1449), and has no die. */
  name_patterns?: string[] | null;
  /** Null when the table is weighted. */
  dice: RollTableDie | null;
  entries: RollTableEntry[];
  ai_provenance?: AiProvenance | null;
};

export type RollTableInsert = Omit<
  TablesInsert<"roll_tables">,
  "id" | "user_id" | "created_at" | "updated_at" | "dice" | "entries" | "ai_provenance"
> & {
  dice: RollTableDie | null;
  entries?: RollTableEntry[];
  ai_provenance?: AiProvenance | null;
};
export type RollTableUpdate = Partial<RollTableInsert>;

/** The editor's working copy: every column the form binds is present, so it reads without undefined checks. */
export type RollTableForm = Omit<RollTableInsert, "notes"> &
  Required<Pick<RollTableInsert, "campaign_id" | "description" | "entries" | "tags" | "ai_provenance" | "players_can_roll">>;

/** A library entry (#1060): no `id` and no `encounter_id`, both minted/wired
 *  when a DM copies the table into a campaign. */
export type LibraryRollTableEntry = {
  min: number;
  max: number;
  label: string;
  notes: string | null;
  weight?: number;
  roll_twice?: boolean;
  /** A name culture's part: which list it is drawn from (`label` is its text). */
  slot?: NamePartSlot;
  /** A name culture's part: what it means. */
  concept?: string;
};

/** A Grimoire-authored roll table (#1060), as `library_roll_tables` holds it; copied into the DM's own table on use. */
export type LibraryRollTable = Omit<Tables<"library_roll_tables">, "dice" | "entries" | "name_patterns"> & {
  /** Null on an ordinary table; a name culture lists the name shapes it builds (#1449), and has no die. */
  name_patterns?: string[] | null;
  dice: RollTableDie | null;
  entries: LibraryRollTableEntry[];
};

// ── Validation ───────────────────────────────────────────────────────────────

/**
 * Returns a human-readable error message if the entry list has gaps or
 * overlaps within [1, die_max], or null if the coverage is clean.
 *
 * Sparse coverage (e.g. only 1–3 on a 1d6) is ALLOWED and intentional —
 * a DM may want "no encounter" on rolls 4–6 — but overlapping ranges and
 * out-of-bounds rolls are always errors.
 */
export function validateEntryRanges(entries: RollTableEntry[], die: RollTableDie): string | null {
  const max = ROLL_TABLE_DIE_MAX[die];
  for (const e of entries) {
    if (!Number.isInteger(e.min) || !Number.isInteger(e.max)) return `Entry "${e.label || "(unnamed)"}" has non-integer range.`;
    if (e.min < 1 || e.max > max) return `Entry "${e.label || "(unnamed)"}" has range ${e.min}–${e.max}, outside 1–${max}.`;
    if (e.min > e.max) return `Entry "${e.label || "(unnamed)"}" has min (${e.min}) greater than max (${e.max}).`;
  }
  // Overlap check — sort by min, then walk.
  const sorted = [...entries].sort((a, b) => a.min - b.min);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].min <= sorted[i - 1].max) {
      return `Entries "${sorted[i - 1].label || "(unnamed)"}" and "${sorted[i].label || "(unnamed)"}" overlap.`;
    }
  }
  return null;
}
