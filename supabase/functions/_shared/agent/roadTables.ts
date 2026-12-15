// The campaign's own encounter tables on a journey (#1222, story 7 for the AI table).
//
// A DM places a roll table on a place in the Atlas ("Coast road encounters" on the Sword Coast). On a journey the
// narrator is told which tables hold for the places the road touches, and may roll on one when it decides chance
// should have a say. Whether anything happens at all stays its call (pacing, not a quota: the maintainer, 18 Nov
// 2026); the table only answers what, in the DM's own words. A place's tables hold for every place inside it,
// unless that place has tables of its own.
//
// The roll is the app's own engine (`src/lib/rollTables/engine.ts`, #1449), so weighted tables, "roll twice" and
// tables named inside an entry read at the table as they do in Grimoire.
//
// Pure: the die is handed in.

import { rollTable, sidesOf, type TableResolver, type TraceRoll } from "../../../../src/lib/rollTables/engine.ts";
import { tablesForPlaces } from "../../../../src/lib/travel/wayTables.ts";
import type { AgentTool } from "./types.ts";

export const ROLL_TABLE_TOOL_NAME = "roll_table";

export const ROLL_TABLE_TOOL: AgentTool = {
  name: ROLL_TABLE_TOOL_NAME,
  description:
    "Rolls on one of the campaign's own tables, behind the screen, and answers with the entry that came up, in the " +
    "Dungeon Master's own words. Use the table_id of a table travel listed for the road. Roll only once you have " +
    "decided that something happens at a stop and chance should say what; never roll to decide whether anything " +
    "happens, and never more than once for the same stop. An entry that names a prepared fight is started with " +
    "start_fight and that encounter_id. The player does not see the roll or the table: tell what it means in the story.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["table_id"],
    properties: { table_id: { type: "string", description: "The id of a table, as travel listed it." } },
  },
};

export interface TableEntry {
  /** 0 on a weighted table's entry that was written without a range: its weight decides, not a face. */
  min: number;
  max: number;
  label: string;
  notes: string | null;
  /** A prepared encounter this entry is, when the DM linked one. */
  encounterId: string | null;
  weight?: number;
  roll_twice?: boolean;
}

/** A table the narrator may roll on, or one an entry names. */
export interface NamedTable {
  id: string;
  name: string;
  /** `1d<n>`, or null for a weighted table. */
  dice: string | null;
  entries: TableEntry[];
}

export interface PlacedTable extends NamedTable {
  /** The place it was put on. */
  placeId: string;
}

/**
 * A table's entries as stored (jsonb the DM's editor wrote), read defensively: anything that is not an entry is
 * left out. Only a table rolled on a die (`dice`) needs a range on each.
 */
export function entriesOf(raw: unknown, dice: string | null): TableEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e: unknown): TableEntry[] => {
    if (typeof e !== "object" || e === null) return [];
    const r = e as Record<string, unknown>;
    if (typeof r.label !== "string" || r.label.trim() === "") return [];
    const ranged = typeof r.min === "number" && typeof r.max === "number";
    if (!ranged && dice !== null) return [];
    return [{
      min: typeof r.min === "number" ? r.min : 0,
      max: typeof r.max === "number" ? r.max : 0,
      label: r.label.trim(),
      notes: typeof r.notes === "string" && r.notes.trim() !== "" ? r.notes.trim() : null,
      encounterId: typeof r.encounter_id === "string" && r.encounter_id !== "" ? r.encounter_id : null,
      ...(typeof r.weight === "number" ? { weight: r.weight } : {}),
      ...(r.roll_twice === true ? { roll_twice: true } : {}),
    }];
  });
}

export interface TableOnTheWay {
  table: PlacedTable;
  /** The place of the way it holds for, by name. */
  forPlace: string;
}

/**
 * The tables that hold for the places of a way, in the way's order, each table once (at the first place it holds
 * for). A place's own tables win; a place with none takes those of the nearest place it lies inside that has any.
 */
export function tablesAlong(
  placeIds: readonly string[],
  parentOf: (id: string) => string | null,
  nameOf: (id: string) => string,
  tables: readonly PlacedTable[],
): TableOnTheWay[] {
  // The rule itself is the app's, shared with the DM's journey line (`src/lib/travel/wayTables.ts`).
  return tablesForPlaces(placeIds, parentOf, tables).map(({ table, placeId }) => ({ table, forPlace: nameOf(placeId) }));
}

/** The line of travel's answer that lists the tables; nothing when the campaign keeps none for this road. */
export function tablesLine(found: readonly TableOnTheWay[]): string | null {
  if (found.length === 0) return null;
  const list = found.map((f) => `"${f.table.name}" (${f.table.dice ?? "weighted"}, table_id ${f.table.id}) for ${f.forPlace}`).join("; ");
  return `Tables the campaign keeps for this road: ${list}. When you decide something happens at a stop and chance should say what, roll with roll_table.`;
}

/** The largest seed asked of the injected die: every value of the engine's 32-bit seed. */
export const SEED_SIDES = 2 ** 32;

const PROBLEMS = { missing: "there is no such table", self: "it would roll on itself", depth: "tables are nested too deep" } as const;

/** The die as told: `1d6`, or a weighted table's total. */
function dieText(dice: string | null, sides: number): string {
  return dice ?? `weighted, out of ${sides}`;
}

/** The throws under the first, one line each, in the order they happened. */
function trace(nodes: readonly TraceRoll<TableEntry>[]): string[] {
  return nodes.flatMap((n) => [
    n.problem ? `- "${n.tableName}" could not be rolled: ${PROBLEMS[n.problem]}.` : `- "${n.tableName}": rolled ${n.rolled}, ${n.entry ? n.text : "no entry covers it"}`,
    ...trace(n.children),
  ]);
}

/** Every entry that came up, the first and the nested ones. */
function cameUp(node: TraceRoll<TableEntry>): TableEntry[] {
  return [...(node.entry ? [node.entry] : []), ...node.children.flatMap(cameUp)];
}

/**
 * What the narrator is told after a roll. `roll(max)` answers a whole number from 1 to max and only seeds the
 * engine; `resolve` answers the tables that entries name. A face no entry covers is an answer too: nothing from
 * the table, and the narrator goes on by itself.
 */
export function rollAnswer(
  table: PlacedTable | undefined,
  roll: (max: number) => number,
  resolve?: TableResolver<TableEntry>,
): { content: string; isError: boolean } {
  if (table === undefined) return { content: "No table of this campaign's road has that id. Use a table_id that travel listed.", isError: true };
  if (sidesOf(table) === 0) return { content: `"${table.name}" has a die or weights this table cannot roll.`, isError: true };
  const result = rollTable<TableEntry>(table, { seed: roll(SEED_SIDES), resolve });
  const die = dieText(table.dice, result.root.sides);
  if (result.entry === null) return { content: `Rolled ${result.rolled} on "${table.name}" (${die}): no entry covers it. Nothing comes of the table; go on as you see fit.`, isError: false };
  const lines = [`Rolled ${result.rolled} on "${table.name}" (${die}): ${result.text}`];
  if (result.root.children.length > 0) lines.push("How it came up:", ...trace(result.root.children));
  const entries = cameUp(result.root);
  for (const note of new Set(entries.flatMap((e) => (e.notes === null ? [] : [e.notes])))) lines.push(`The Dungeon Master's note: ${note}`);
  for (const id of new Set(entries.flatMap((e) => (e.encounterId === null ? [] : [e.encounterId])))) {
    lines.push(`This is a prepared fight: start it with start_fight and encounter_id ${id} when it comes to blows.`);
  }
  return { content: lines.join("\n"), isError: false };
}
