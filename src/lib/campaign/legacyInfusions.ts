import { supabase } from "@/lib/supabase";

/**
 * A backup or bundle written before #1296 wave 3 (migration 20261203145401) names a character's Artificer infusions:
 * `class_choices.infusions_known` holds infusion names and `active_infusions` holds `{ name, inv_item_id }`. The
 * infusions are now feature rows in the Grimoire System book, and both hold row ids (`{ feature_id, inv_item_id }`).
 * The rows get an id of their own in each database, so the names are looked up where the file is restored, the way
 * the migration turned the stored ones. A name with no row is dropped: it would show as nothing and still count
 * against the infusions the character may know.
 */

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An infusions_known entry written as a name, not a row id. */
function isName(value: unknown): value is string {
  return typeof value === "string" && !UUID.test(value);
}

function knownOf(member: Row): unknown[] {
  const choices = member.class_choices;
  if (!isRow(choices)) return [];
  const known = choices.infusions_known;
  return Array.isArray(known) ? known : typeof known === "string" ? [known] : [];
}

/** The infusion names a character row still holds, in either place. */
export function legacyInfusionNames(member: Row): string[] {
  const names = knownOf(member).filter(isName);
  if (Array.isArray(member.active_infusions)) {
    for (const entry of member.active_infusions) if (isRow(entry) && typeof entry.name === "string") names.push(entry.name);
  }
  return names;
}

/** The character row with its infusion names turned into row ids. A row that holds no names is returned as it is. */
export function upgradeMemberInfusions<T extends Row>(member: T, idByName: ReadonlyMap<string, string>): T {
  if (legacyInfusionNames(member).length === 0) return member;
  const out: Row = { ...member };
  if (isRow(member.class_choices) && "infusions_known" in member.class_choices) {
    const ids = knownOf(member).flatMap((entry) => (isName(entry) ? (idByName.has(entry) ? [idByName.get(entry)!] : []) : [entry]));
    out.class_choices = { ...member.class_choices, infusions_known: ids };
  }
  if (Array.isArray(member.active_infusions)) {
    out.active_infusions = member.active_infusions.flatMap((entry) => {
      if (!isRow(entry) || typeof entry.name !== "string") return [entry];
      const id = idByName.get(entry.name);
      return id === undefined ? [] : [{ feature_id: id, inv_item_id: entry.inv_item_id }];
    });
  }
  return out as T;
}

/** A file whose characters hold infusion row ids. Asks the database only when some character still holds names. */
export async function upgradeLegacyInfusions<T>(file: T): Promise<T> {
  if (!isRow(file) || !Array.isArray(file.party_members)) return file;
  const members = file.party_members.filter(isRow);
  const names = [...new Set(members.flatMap(legacyInfusionNames))];
  if (names.length === 0) return file;
  const { data, error } = await supabase
    .from("class_features")
    .select("id, name")
    .is("user_id", null)
    .eq("source_document_key", "grimoire-system")
    .eq("mechanics->option_of->>set", "artificer_infusion")
    .in("name", names);
  if (error) throw error;
  const idByName = new Map(data.map((row) => [row.name, row.id]));
  return { ...file, party_members: file.party_members.map((m) => (isRow(m) ? upgradeMemberInfusions(m, idByName) : m)) } as T;
}
