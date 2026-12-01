import { itemRefOn, splitItemRef } from "@/lib/itemRef";
import { randomBaseRef } from "@/rules/items/randomBase";
import { supabase } from "@/lib/supabase";
import type { ItemBases } from "@/types/itemRules.types";

/**
 * A file written before the magic item families were folded (#1359, migration 20261201121717) names library rows that no longer
 * exist: "srd_srd_flame_tongue_longsword" is now the entry "srd_srd_flame_tongue" on its longsword. Their ids are turned as the
 * migration turned the stored ones. A row that holds an entry which has gained bases since the file was written gets one at
 * random, as any import does.
 */
interface Folded {
  entry: string;
  /** Null for an entry that comes on no bases. */
  base: string | null;
  /** The base the old row named, also where the entry keeps none: the kind of weapon a mastery is of. */
  kind: string;
}

/** Tables whose rows may leave the base open: an ingredient with none takes any. */
const OPEN_TABLES: ReadonlySet<string> = new Set(["crafting_recipe_ingredients"]);

async function foldedItems(): Promise<ReadonlyMap<string, Folded>> {
  // Loaded when a file is imported, not with the page.
  const { FOLDED_ITEMS, FOLDED_WITHOUT_BASE } = await import("./foldedItems.data");
  const without = new Set(FOLDED_WITHOUT_BASE);
  const map = new Map<string, Folded>();
  let entry = "";
  for (const line of FOLDED_ITEMS.split("\n")) {
    if (!line.startsWith(" ")) {
      entry = line;
      continue;
    }
    const [old, kind] = line.trim().split(" ");
    map.set(old, { entry, base: without.has(entry) ? null : kind, kind });
  }
  return map;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function turned(value: unknown, folded: ReadonlyMap<string, Folded>): unknown {
  if (typeof value === "string") {
    const f = folded.get(value);
    return f === undefined ? value : itemRefOn(f.entry, f.base);
  }
  if (Array.isArray(value)) return value.map((v) => turned(v, folded));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (key === "library_item_id" && typeof v === "string") {
      const f = folded.get(v);
      out[key] = f === undefined ? v : f.entry;
      if (f !== undefined && f.base !== null) out.base_library_item_id = f.base;
    } else if (key === "weapon_masteries" && Array.isArray(v)) {
      out[key] = [...new Set(v.map((id: unknown) => { const f = typeof id === "string" ? folded.get(id) : undefined; return f === undefined ? id : f.kind; }))];
    } else if (key !== "base_library_item_id" || out.base_library_item_id === undefined) {
      out[key] = turned(v, folded);
    }
  }
  return out;
}

/** Rows that hold a library item and name no base. */
function baseless(value: unknown, found: Record<string, unknown>[]): void {
  if (Array.isArray(value)) {
    for (const v of value) baseless(v, found);
    return;
  }
  if (!isRecord(value)) return;
  if (typeof value.library_item_id === "string" && (value.base_library_item_id === undefined || value.base_library_item_id === null)) found.push(value);
  for (const [key, v] of Object.entries(value)) if (!OPEN_TABLES.has(key)) baseless(v, found);
}

const READ_AT_ONCE = 200;

async function entriesWithBases(ids: readonly string[]): Promise<Map<string, ItemBases>> {
  const bases = new Map<string, ItemBases>();
  for (let at = 0; at < ids.length; at += READ_AT_ONCE) {
    const { data, error } = await supabase.from("library_items").select("id, bases").in("id", ids.slice(at, at + READ_AT_ONCE)).not("bases", "is", null);
    if (error) throw new Error(`Reading the library's items failed: ${error.message}`);
    for (const row of data) bases.set(row.id, row.bases as unknown as ItemBases);
  }
  return bases;
}

/** An export file with every reference to a library item as today's library names it. The file itself is left as it is. */
export async function upgradeFoldedItems<T>(file: T): Promise<T> {
  const upgraded = turned(file, await foldedItems()) as T;
  const rows: Record<string, unknown>[] = [];
  baseless(upgraded, rows);
  const bases = await entriesWithBases([...new Set(rows.map((row) => row.library_item_id as string))]);
  for (const row of rows) {
    const id = row.library_item_id as string;
    const { baseId } = splitItemRef(randomBaseRef({ id, bases: bases.get(id) }));
    if (baseId !== null) row.base_library_item_id = baseId;
  }
  return upgraded;
}
