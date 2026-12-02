import type { Json } from "../../types/database.generated.ts";

/**
 * Protecting what an admin (or a later enhancement pass) wrote over an imported row. A re-import refreshes an owned field
 * only while the row still holds what the import last wrote there, which the row remembers in `provenance.imported`.
 * One implementation for every importer: the class features' `mechanics` and an item's `armor`, `mechanics` and `bases` both
 * use it, so the rule cannot drift between them. Pure; relative imports only.
 */

/** Structural equality for jsonb values: key order never matters, array order does. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => jsonEqual(v, b[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = Object.keys(ao);
  return keys.length === Object.keys(bo).length && keys.every((k) => k in bo && jsonEqual(ao[k], bo[k]));
}

/** A value nobody has filled in: the column default of an unedited field. */
function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return true;
  return typeof value === "object" && Object.keys(value).length === 0;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The owned fields of an incoming row: what the import records as "last written". */
export function baselineOf(fields: readonly string[], row: Readonly<Record<string, unknown>>): Record<string, Json> {
  const out: Record<string, Json> = {};
  // The owned fields are text and jsonb columns of the row, so what they hold is `Json` already.
  for (const field of fields) out[field] = (row[field] ?? null) as Json;
  return out;
}

/**
 * Per owned field: refreshed when the row still holds what the import last wrote (or, with no record of that, is empty);
 * otherwise the current value stays and the field is reported in `kept`. A field the incoming row has no opinion on (absent)
 * is left exactly as it is, baseline included. `baseline` is the new `provenance.imported`; `update` has only the fields that change.
 */
export function mergeOwnedFields(
  fields: readonly string[],
  current: Readonly<Record<string, unknown>>,
  incoming: Readonly<Record<string, unknown>>,
): { update: Record<string, unknown>; kept: string[]; baseline: Record<string, unknown> } {
  const baseline = { ...asRecord(asRecord(current.provenance).imported) };
  const update: Record<string, unknown> = {};
  const kept: string[] = [];
  for (const field of fields) {
    if (!(field in incoming)) continue;
    const have = current[field];
    const want = incoming[field] ?? null;
    const hasBaseline = field in baseline;
    if (jsonEqual(have, want)) {
      baseline[field] = want;
    } else if (hasBaseline ? jsonEqual(have, baseline[field]) : isEmptyValue(have)) {
      update[field] = want;
      baseline[field] = want;
    } else {
      kept.push(field);
    }
  }
  return { update, kept, baseline };
}

/**
 * What of a library item a re-import protects: its rules (`bases` are the library's own, #1359: the importer never reads any), the tags the
 * rules read (which weapons ammunition fits), where the item is worn and whether it is a day's food (both read from words once, so an
 * admin's correction must outlive the next import), and the
 * facts the library has corrected or filled in where the source is empty or wrong.
 */
export const ITEM_OWNED_FIELDS = ["armor", "mechanics", "bases", "tags", "cost", "weight", "damage_rolls", "item_type", "requires_attunement", "worn_slot", "is_ration"] as const;

/**
 * The row a re-import writes for an item that already exists: the incoming row with its owned fields kept as the
 * stored row has them wherever they no longer equal what the import last wrote there, and the baseline brought forward.
 * `kept` names the fields left alone, for the report. A row with no stored twin is written as it comes, with a fresh baseline.
 */
export function mergeImportedItem<T extends Record<string, unknown>>(
  current: Readonly<Record<string, unknown>> | null,
  incoming: T,
): { row: T; kept: string[] } {
  if (current === null) {
    return { row: { ...incoming, provenance: { ...asRecord(incoming.provenance), imported: baselineOf(ITEM_OWNED_FIELDS.filter((f) => f in incoming), incoming) } }, kept: [] };
  }
  const { update, kept, baseline } = mergeOwnedFields(ITEM_OWNED_FIELDS, current, incoming);
  const row: Record<string, unknown> = { ...incoming };
  for (const field of ITEM_OWNED_FIELDS) row[field] = field in update ? update[field] : current[field];
  row.provenance = { ...asRecord(current.provenance), ...asRecord(incoming.provenance), imported: baseline };
  return { row: row as T, kept };
}

/** What a seed reads of a stored item to protect it: its identity, the owned fields and the provenance that holds their baseline. */
export interface StoredItemRules {
  source_document_key: string;
  source_record_key: string;
  armor: unknown;
  mechanics: unknown;
  bases: unknown;
  tags: unknown;
  cost: unknown;
  weight: unknown;
  damage_rolls: unknown;
  item_type: unknown;
  requires_attunement: unknown;
  worn_slot: unknown;
  is_ration: unknown;
  provenance: unknown;
}

/**
 * The incoming rows that still have a row of their own (#1359): the library keeps one entry per magic item, so a book's "Flame Tongue
 * (Longsword)" is one of an entry's bases, whose `provenance.folded` names the records it stands for. Importing one again would bring
 * the repeated row back.
 */
export function withoutFolded<T extends { source_document_key?: string | null; source_record_key?: string | null }>(rows: readonly T[], stored: readonly StoredItemRules[]): T[] {
  const folded = new Set(
    stored.flatMap((s) => {
      const keys = asRecord(s.provenance).folded;
      return Array.isArray(keys) ? keys.map((key) => `${s.source_document_key}\u0000${String(key)}`) : [];
    }),
  );
  return rows.filter((row) => {
    const identity = identityOf(row);
    return identity === null || !folded.has(identity);
  });
}

/** A row's source identity, or null for a row that has none and so cannot have a stored twin. */
function identityOf(row: { source_document_key?: string | null; source_record_key?: string | null }): string | null {
  return typeof row.source_document_key === "string" && typeof row.source_record_key === "string" ? `${row.source_document_key}\u0000${row.source_record_key}` : null;
}

/**
 * Every incoming item row, merged with the stored twin that has its source identity (`mergeImportedItem`). Returns the rows
 * to upsert and, per row that kept a stored value, which fields it kept, for the seed's report.
 */
export function mergeImportedItems<T extends Record<string, unknown> & { name: string; source_document_key?: string | null; source_record_key?: string | null }>(
  rows: readonly T[],
  stored: readonly StoredItemRules[],
): { rows: T[]; kept: { name: string; fields: string[] }[] } {
  const byIdentity = new Map(stored.flatMap((s) => { const id = identityOf(s); return id === null ? [] : [[id, s] as const]; }));
  const kept: { name: string; fields: string[] }[] = [];
  const merged = rows.map((row) => {
    const identity = identityOf(row);
    const twin = identity === null ? undefined : byIdentity.get(identity);
    const result = mergeImportedItem(twin === undefined ? null : { ...twin }, row);
    if (result.kept.length > 0) kept.push({ name: row.name, fields: result.kept });
    return result.row;
  });
  return { rows: merged, kept };
}
