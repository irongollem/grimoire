/**
 * The roll table engine (#1449): a seeded roll on a die or weighted table,
 * following tables named inside entries and "roll twice". Pure, and shared with
 * the edge functions, so relative imports only and its own structural types.
 */

import { createRng } from "../rng.ts";
import { labelSegments } from "./refs.ts";
import { totalWeight, weightOf } from "./weights.ts";

export const TABLE_SELF_REFUSAL = "A table can't roll on itself.";

/** How many tables deep a roll follows tokens below the one rolled. */
export const MAX_NESTING_DEPTH = 5;

const NOTHING = "(nothing)";
const MISSING = "(missing table)";

export interface RollableEntry {
  min: number;
  max: number;
  label: string;
  weight?: number;
  roll_twice?: boolean;
}

export interface RollableTable<E extends RollableEntry> {
  id: string;
  name: string;
  /** `1d<n>`, or null for a weighted table. */
  dice: string | null;
  entries: readonly E[];
}

export type TableResolver<E extends RollableEntry> = (id: string) => RollableTable<E> | null;

export interface TraceRoll<E extends RollableEntry> {
  tableId: string;
  tableName: string;
  /** The die's faces, or the total weight rolled among. */
  sides: number;
  /** Null when nothing could be rolled. */
  rolled: number | null;
  /** Null when no entry covers the face. */
  entry: E | null;
  /** The entry's label with every token replaced by what it rolled. */
  text: string;
  /** Nested rolls in the order they happened, "roll twice" ones included. */
  children: TraceRoll<E>[];
  problem?: "missing" | "self" | "depth";
}

export interface TableRoll<E extends RollableEntry> {
  seed: number;
  rolled: number | null;
  entry: E | null;
  text: string;
  root: TraceRoll<E>;
}

interface Draw<E> {
  sides: number;
  rolled: number | null;
  entry: E | null;
}

function dieSides(dice: string): number {
  const match = /^1d(\d+)$/.exec(dice);
  return match ? Number(match[1]) : 0;
}

export function sidesOf<E extends RollableEntry>(table: Pick<RollableTable<E>, "dice" | "entries">): number {
  return table.dice === null ? totalWeight(table.entries) : dieSides(table.dice);
}

/**
 * One throw on one table. `again` is a throw made by "roll twice", which leaves
 * those entries out; null means that leaves nothing to throw for.
 */
function draw<E extends RollableEntry>(table: RollableTable<E>, rng: () => number, again: boolean): Draw<E> | null {
  const throwOf = (sides: number) => Math.floor(rng() * sides);

  if (table.dice === null) {
    const pool = again ? table.entries.filter((e) => !e.roll_twice) : table.entries;
    const sides = totalWeight(pool);
    if (sides === 0) return again ? null : { sides, rolled: null, entry: null };
    const rolled = throwOf(sides) + 1;
    let reached = 0;
    const entry = pool.find((e) => rolled <= (reached += weightOf(e))) ?? null;
    return { sides, rolled, entry };
  }

  const sides = dieSides(table.dice);
  const entryOn = (face: number) => table.entries.find((e) => face >= e.min && face <= e.max) ?? null;
  const faces = Array.from({ length: sides }, (_, i) => i + 1).filter((face) => !again || !entryOn(face)?.roll_twice);
  if (faces.length === 0) return again ? null : { sides, rolled: null, entry: null };
  const rolled = faces[throwOf(faces.length)];
  return { sides, rolled, entry: entryOn(rolled) };
}

export function rollTable<E extends RollableEntry>(
  table: RollableTable<E>,
  options: { seed: number; resolve?: TableResolver<E> },
): TableRoll<E> {
  const rng = createRng(options.seed);
  const resolve: TableResolver<E> = options.resolve ?? (() => null);

  /** `path` is this table and every table above it. */
  function finish(current: RollableTable<E>, drawn: Draw<E>, path: RollableTable<E>[]): TraceRoll<E> {
    const roll = { tableId: current.id, tableName: current.name, ...drawn };
    if (!drawn.entry) return { ...roll, text: NOTHING, children: [] };

    if (drawn.entry.roll_twice) {
      const twice: TraceRoll<E>[] = [];
      for (let i = 0; i < 2; i++) {
        const next = draw(current, rng, true);
        if (next) twice.push(finish(current, next, path));
      }
      // Nothing but "roll twice" entries: the label stands as written.
      if (twice.length) return { ...roll, text: twice.map((t) => t.text).join("; "), children: twice };
    }

    const children: TraceRoll<E>[] = [];
    const text = labelSegments(drawn.entry.label)
      .map((segment) => {
        if (segment.kind === "text") return segment.text;
        const child = follow(segment.id, path);
        children.push(child);
        return child.text;
      })
      .join("");
    return { ...roll, text, children };
  }

  function refused(tableId: string, tableName: string, problem: "missing" | "self" | "depth"): TraceRoll<E> {
    return { tableId, tableName, sides: 0, rolled: null, entry: null, text: tableName, children: [], problem };
  }

  function follow(id: string, path: RollableTable<E>[]): TraceRoll<E> {
    const above = path.find((t) => t.id === id);
    if (above) return refused(id, above.name, "self");
    const target = resolve(id);
    if (!target) return refused(id, MISSING, "missing");
    // The root is depth 0, so the path is one longer than the depth.
    if (path.length > MAX_NESTING_DEPTH) return refused(id, target.name, "depth");
    return enter(target, path);
  }

  function enter(target: RollableTable<E>, above: RollableTable<E>[]): TraceRoll<E> {
    // Only a "roll twice" throw can come back empty-handed.
    const drawn = draw(target, rng, false)!;
    return finish(target, drawn, [...above, target]);
  }

  const root = enter(table, []);
  return { seed: options.seed, rolled: root.rolled, entry: root.entry, text: root.text, root };
}
