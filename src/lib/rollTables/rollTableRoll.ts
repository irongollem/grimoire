/**
 * Rolling a roll table in the app: the one client entry point. The seed and the
 * dice sound come from the central roller; the rules are `engine.ts`.
 */

import { rollSeed } from "@/lib/dice/roller";
import { rollTable, type RollableEntry, type TableResolver, type TableRoll } from "@/lib/rollTables/engine";
import type { LibraryRollTable, RollTable } from "@/types/rollTable.types";
import type { EntryRef } from "@/types/tableQuestion.types";

/** What a rolled entry may carry, an own table's or a library one's. */
export type RolledEntry = RollableEntry & {
  id?: string;
  encounter_id?: string | null;
  notes?: string | null;
  /** The creature, item or NPC a campaign entry names (`RollTableEntry.ref`). */
  ref?: EntryRef | null;
};

export type RollTableRollResult = TableRoll<RolledEntry>;

/** Roll a table, following the tables its entries name when `resolve` is given. */
export function rollOnTable(
  table: RollTable | LibraryRollTable,
  resolve?: TableResolver<RolledEntry>,
): RollTableRollResult {
  return rollTable<RolledEntry>(table, { seed: rollSeed(), resolve });
}
