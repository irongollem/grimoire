/**
 * Rolling one library table for a rolled preview (#1449 round 4a): the shared step of the NPC, Trinket and Rumour
 * rollers. A part's value is a pure function of (its table, its seed): nothing here reads a clock or `Math.random`, so a
 * re-render never rerolls a part and a test fixes a seed.
 */
import { createRng } from "@/lib/rng";
import { rollTable, type RollableEntry, type TableResolver } from "@/lib/rollTables/engine";
import type { RolledEntry } from "@/lib/rollTables/rollTableRoll";
import { sourceLine } from "@/lib/rollTables/tablesBook";
import type { RolledPart } from "@/lib/ask/askRoll";
import type { LibraryRollTable, RollTable } from "@/types/rollTable.types";

/** Finds a table by id among the campaign's own and the switched-on books': `useFamiliarTables().resolve`. */
export type FindTable = (id: string) => RollTable | LibraryRollTable | null;

/** A seed for one part of a draft, from the draft's seed: the same (seed, key) always gives the same one, and two keys differ. */
export function partSeed(seed: number, key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return Math.floor(createRng((seed ^ hash) >>> 0)() * 0x7fffffff);
}

export interface TableRollText {
  text: string;
  tableName: string;
}

/**
 * One roll of the table `id` from `seed`, following the tables its entries name; null when the table is not there
 * (its book is not switched on). A table with nothing to land on reads as the engine's "(nothing)", never as missing.
 */
export function rollTableText(find: FindTable, id: string, seed: number): TableRollText | null {
  const table = find(id);
  if (!table) return null;
  const resolve: TableResolver<RolledEntry> = (nested) => find(nested);
  const rolled = rollTable<RolledEntry & RollableEntry>(table, { seed, resolve });
  return { text: rolled.text.trim(), tableName: table.name };
}

/** A part rolled from a table: null when the table is not there. */
export function rollTablePart(find: FindTable, spec: { key: string; label: string; tableId: string }, seed: number): RolledPart | null {
  const rolled = rollTableText(find, spec.tableId, seed);
  if (!rolled) return null;
  return { key: spec.key, label: spec.label, value: rolled.text, source: sourceLine(rolled.tableName), rollable: true };
}
